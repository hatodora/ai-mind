/**
 * 退会時の通報記録の扱い（functions/src/reports.ts）の実動テスト。
 * Firestore エミュレータの上で動かす:
 *   firebase emulators:exec --only firestore,auth "npm run test:rules"
 *
 * 守るもの（プライバシーポリシー第6条）:
 *  - 退会すると、通報の記録から通報者のアカウント ID を取り除く（文書 ID からも）
 *  - 取り除いた記録は、退会から 1 年たったら削除する
 *  - 現役の利用者の通報は消さない
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  REPORT_RETENTION_MS,
  anonymizeReportsOf,
  purgeExpiredReports,
} from "../functions/src/reports";

// functions/ 側の firebase-admin を、本体と «同じ実体» で使う
const fnRequire = createRequire(resolve(__dirname, "../functions/package.json"));
const { initializeApp, getApps } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");

let db: ReturnType<typeof getFirestore>;
const T = Date.UTC(2026, 11, 10);

beforeAll(() => {
  if (getApps().length === 0) {
    initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? "mindmap-rules-test" });
  }
  db = getFirestore();
});

async function clearReports() {
  const docs = await db.collection("reports").listDocuments();
  await Promise.all(docs.map((d: { delete: () => Promise<unknown> }) => d.delete()));
}

async function seed(r: Record<string, unknown>) {
  await db.doc(`reports/${r.id as string}`).set(r);
}

const postReport = (uid: string, postId: string) => ({
  id: `${uid}__${postId}__post`,
  targetType: "post",
  postId,
  reporterUid: uid,
  reason: "spam",
  detail: "宣伝です",
  status: "new",
  createdAt: 1_000,
});
const commentReport = (uid: string, postId: string, commentId: string) => ({
  id: `${uid}__${postId}__${commentId}`,
  targetType: "comment",
  postId,
  commentId,
  reporterUid: uid,
  reason: "harassment",
  status: "new",
  createdAt: 2_000,
});

async function allReports() {
  const snap = await db.collection("reports").get();
  return snap.docs.map((d: { id: string; data: () => Record<string, unknown> }) => ({
    docId: d.id,
    ...d.data(),
  }));
}

beforeEach(clearReports);

describe("anonymizeReportsOf", () => {
  it("退会した人の通報を、通報者 ID を外した別の文書へ移す", async () => {
    await seed(postReport("u1", "p1"));
    await seed(commentReport("u1", "p2", "c9"));
    await seed(postReport("u2", "p1"));

    expect(await anonymizeReportsOf(db, "u1", T)).toBe(2);

    const all = await allReports();
    // u1 の名残は文書 ID にも中身にも残らない
    expect(all.some((r) => r.docId.startsWith("u1__"))).toBe(false);
    // （自動採番の ID に偶然 "u1" が含まれうるので、文字列の包含ではなく値の一致で見る）
    expect(all.some((r) => Object.values(r).includes("u1"))).toBe(false);

    const moved = all.filter((r) => r.docId.startsWith("deleted__"));
    expect(moved).toHaveLength(2);
    for (const r of moved) {
      expect(r.id).toBe(r.docId);
      expect(r).not.toHaveProperty("reporterUid");
      expect(r.reporterDeletedAt).toBe(T);
    }
    // 通報の中身（対象・理由・詳細・状態・日時）はそのまま
    const post = moved.find((r) => r.targetType === "post")!;
    expect(post).toMatchObject({
      postId: "p1",
      reason: "spam",
      detail: "宣伝です",
      status: "new",
      createdAt: 1_000,
    });
    const comment = moved.find((r) => r.targetType === "comment")!;
    expect(comment).toMatchObject({ postId: "p2", commentId: "c9", reason: "harassment" });

    // 他の人の通報は変わらない
    expect(all.find((r) => r.docId === "u2__p1__post")).toMatchObject({
      reporterUid: "u2",
    });
  });

  it("2 回実行しても（退会処理の再実行）、記録が増えたり壊れたりしない", async () => {
    await seed(postReport("u1", "p1"));
    expect(await anonymizeReportsOf(db, "u1", T)).toBe(1);
    expect(await anonymizeReportsOf(db, "u1", T + 5)).toBe(0);
    const all = await allReports();
    expect(all).toHaveLength(1);
    expect(all[0].reporterDeletedAt).toBe(T);
  });

  it("通報していない人なら何もしない", async () => {
    await seed(postReport("u2", "p1"));
    expect(await anonymizeReportsOf(db, "u1", T)).toBe(0);
    expect(await allReports()).toHaveLength(1);
  });
});

describe("purgeExpiredReports", () => {
  it("保管期間は 1 年", () => {
    expect(REPORT_RETENTION_MS).toBe(365 * 24 * 60 * 60 * 1000);
  });

  it("退会からちょうど 1 年までは残し、それを過ぎたら削除する", async () => {
    await seed(postReport("u1", "p1"));
    await anonymizeReportsOf(db, "u1", T);

    expect(await purgeExpiredReports(db, T + REPORT_RETENTION_MS)).toBe(0);
    expect(await allReports()).toHaveLength(1);

    expect(await purgeExpiredReports(db, T + REPORT_RETENTION_MS + 1)).toBe(1);
    expect(await allReports()).toHaveLength(0);
  });

  it("現役の利用者の通報は、古くても削除しない", async () => {
    await seed(postReport("u2", "p1"));
    expect(await purgeExpiredReports(db, T + 10 * REPORT_RETENTION_MS)).toBe(0);
    expect(await allReports()).toHaveLength(1);
  });
});
