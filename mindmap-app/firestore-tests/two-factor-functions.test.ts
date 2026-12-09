/**
 * 2要素認証の Cloud Functions（functions/src/two-factor.ts）の実動テスト。
 *
 * Firestore と Auth のエミュレータの上で、本物のハンドラを呼ぶ。
 *   firebase emulators:exec --only firestore,auth "npm run test:rules"
 *
 * 主に守るもの:
 *  - 間違えた回数が «実際に保存される» こと。
 *    トランザクションの中で数えてから例外を投げると、ロールバックされて
 *    回数が増えず、総当たりに上限が効かなかった（セキュリティ監査で発覚）。
 *  - 検証が «このサインインより後» のものだけ有効になること。
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// メールは送らず、送ろうとした本文から6桁を取り出す
const sent: { to: string; text: string }[] = [];
vi.mock("../functions/src/mail", async (orig) => ({
  ...(await orig<typeof import("../functions/src/mail")>()),
  sendMail: async (m: { to: string; text: string }) => {
    sent.push({ to: m.to, text: m.text });
  },
}));

import {
  MFA_SESSION_MS,
  handleSetTwoFactorEnabled,
  handleStartTwoFactor,
  handleVerifyTwoFactor,
  mfaBoundToSession,
  mfaSessionOk,
} from "../functions/src/two-factor";

// functions/ 側の firebase-admin を、ハンドラと «同じ実体» で使う
const fnRequire = createRequire(resolve(__dirname, "../functions/package.json"));
const { initializeApp, getApps } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");
const { getAuth } = fnRequire("firebase-admin/auth");

let seq = 0;
function newUser() {
  seq += 1;
  return { uid: `tf-user-${Date.now()}-${seq}`, email: `tf${seq}@example.com` };
}

type Req = Parameters<typeof handleStartTwoFactor>[0];
function req(
  u: { uid: string; email: string },
  data: unknown = {},
  extraToken: Record<string, unknown> = {},
): Req {
  return {
    data,
    auth: {
      uid: u.uid,
      token: { email: u.email, email_verified: true, ...extraToken },
    },
  } as unknown as Req;
}

const lastCode = () => /(\d{6})/.exec(sent[sent.length - 1].text)![1];
const wrongOf = (code: string) => (code === "000000" ? "111111" : "000000");

async function codeOf(u: { uid: string; email: string }) {
  await handleStartTwoFactor(req(u));
  return lastCode();
}

async function codeFor(
  fn: Promise<unknown>,
): Promise<string> {
  try {
    await fn;
    return "ok";
  } catch (e) {
    return (e as { code: string }).code;
  }
}

beforeAll(() => {
  if (getApps().length === 0) {
    initializeApp({
      projectId: process.env.GCLOUD_PROJECT ?? "mindmap-rules-test",
    });
  }
});

beforeEach(() => {
  sent.length = 0;
});

describe("確認コードの照合", () => {
  it("間違えた回数が保存され、上限を超えたら正しいコードでも通らない", async () => {
    const u = newUser();
    const code = await codeOf(u);

    // 5回間違える。回数は «実際に» 増えていること（ロールバックされないこと）
    for (let i = 1; i <= 5; i++) {
      const r = await codeFor(
        handleVerifyTwoFactor(req(u, { code: wrongOf(code) })),
      );
      expect(r).toBe("permission-denied");
      const snap = await getFirestore()
        .doc(`twoFactorChallenges/${u.uid}`)
        .get();
      expect(snap.data().attempts).toBe(i);
    }

    // 上限に達したあとは、正しいコードでも拒否される
    expect(await codeFor(handleVerifyTwoFactor(req(u, { code })))).toBe(
      "resource-exhausted",
    );
  });

  it("正しいコードなら通り、mfa クレームが付き、コードは使い切られる", async () => {
    const u = newUser();
    await getAuth().createUser({ uid: u.uid, email: u.email });
    const code = await codeOf(u);

    const before = Date.now();
    const res = await handleVerifyTwoFactor(req(u, { code }));
    expect(res.verifiedAt).toBeGreaterThanOrEqual(before);

    const rec = await getAuth().getUser(u.uid);
    expect(rec.customClaims.mfa).toBe(res.verifiedAt);
    const snap = await getFirestore().doc(`twoFactorChallenges/${u.uid}`).get();
    expect(snap.exists).toBe(false);

    // 使い回しはできない
    expect(await codeFor(handleVerifyTwoFactor(req(u, { code })))).toBe(
      "failed-precondition",
    );
  });

  it("期限切れのコードは拒否され、控えも消える", async () => {
    const u = newUser();
    const code = await codeOf(u);
    await getFirestore()
      .doc(`twoFactorChallenges/${u.uid}`)
      .update({ expiresAt: Date.now() - 1 });

    expect(await codeFor(handleVerifyTwoFactor(req(u, { code })))).toBe(
      "deadline-exceeded",
    );
    const snap = await getFirestore().doc(`twoFactorChallenges/${u.uid}`).get();
    expect(snap.exists).toBe(false);
  });

  it("再送すると間違えた回数は数え直しになる（ただし1時間5回まで）", async () => {
    const u = newUser();
    let code = await codeOf(u);
    await codeFor(handleVerifyTwoFactor(req(u, { code: wrongOf(code) })));
    // 再送の間隔（60秒）を飛ばすため、送信時刻を巻き戻す
    for (let i = 0; i < 4; i++) {
      await getFirestore()
        .doc(`twoFactorChallenges/${u.uid}`)
        .update({ lastSentAt: Date.now() - 61_000 });
      code = await codeOf(u);
    }
    await getFirestore()
      .doc(`twoFactorChallenges/${u.uid}`)
      .update({ lastSentAt: Date.now() - 61_000 });
    // 6回目の発行は拒否（総当たりを再送で延々と続けられない）
    expect(await codeFor(handleStartTwoFactor(req(u)))).toBe(
      "resource-exhausted",
    );
  });
});

describe("有効化・無効化は «このサインインの後» の検証が要る", () => {
  const nowSec = () => Math.floor(Date.now() / 1000);

  it("別人が新しくサインインした場合は、直前の検証があっても拒否", async () => {
    const u = newUser();
    await getAuth().createUser({ uid: u.uid, email: u.email });
    const r = req(
      u,
      { enabled: false },
      { mfaRequired: true, mfa: Date.now() - 60_000, auth_time: nowSec() },
    );
    expect(await codeFor(handleSetTwoFactorEnabled(r))).toBe(
      "failed-precondition",
    );
  });

  it("同じサインインの中で通した直後なら切り替えられる", async () => {
    const u = newUser();
    await getAuth().createUser({ uid: u.uid, email: u.email });
    const r = req(
      u,
      { enabled: true },
      { mfa: Date.now() - 60_000, auth_time: nowSec() - 3600 },
    );
    await expect(handleSetTwoFactorEnabled(r)).resolves.toEqual({
      enabled: true,
    });
    const rec = await getAuth().getUser(u.uid);
    expect(rec.customClaims.mfaRequired).toBe(true);
  });
});

describe("mfaSessionOk（AI・招待・退会など Functions 共通の関門）", () => {
  const NOW = 1_800_000_000_000;
  const sec = (ms: number) => Math.floor(ms / 1000);

  it("有効にしていない人は常に通す", () => {
    expect(mfaSessionOk({}, NOW)).toBe(true);
    expect(mfaSessionOk({ mfaRequired: false }, NOW)).toBe(true);
  });

  it("有効にしていて未検証なら通さない", () => {
    expect(mfaSessionOk({ mfaRequired: true }, NOW)).toBe(false);
  });

  it("サインインより前の検証は通さない（パスワードを盗んだ別人）", () => {
    const t = { mfaRequired: true, mfa: NOW - 86_400_000, auth_time: sec(NOW) };
    expect(mfaSessionOk(t, NOW)).toBe(false);
    expect(mfaBoundToSession(t)).toBe(false);
  });

  it("サインインの後に通した検証は通す", () => {
    const t = {
      mfaRequired: true,
      mfa: NOW - 60_000,
      auth_time: sec(NOW - 86_400_000),
    };
    expect(mfaSessionOk(t, NOW)).toBe(true);
  });

  it("30日を過ぎたら通さない / 未来の時刻・数値でない値は通さない", () => {
    const base = { mfaRequired: true, auth_time: 0 };
    expect(mfaSessionOk({ ...base, mfa: NOW - MFA_SESSION_MS }, NOW)).toBe(false);
    expect(mfaSessionOk({ ...base, mfa: NOW + 1000 }, NOW)).toBe(false);
    expect(mfaSessionOk({ ...base, mfa: "1" }, NOW)).toBe(false);
  });
});
