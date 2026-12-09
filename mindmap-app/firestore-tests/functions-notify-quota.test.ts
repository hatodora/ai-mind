/**
 * 管理者通知メールの 1 日の上限（functions/src/notify.ts の reserveNotifySlot）の実動テスト。
 * Firestore エミュレータの上で、本物のトランザクションを使う。
 *   firebase emulators:exec --only firestore,auth "npm run test:rules"
 *
 * 守るもの: 上限を超えて枠が取れないこと（同時に取りに来ても）、日付が変わったら数え直すこと。
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reserveNotifySlot } from "../functions/src/notify";

// functions/ 側の firebase-admin を、本体と «同じ実体» で使う
const fnRequire = createRequire(resolve(__dirname, "../functions/package.json"));
const { initializeApp, getApps } = fnRequire("firebase-admin/app");
const { getFirestore } = fnRequire("firebase-admin/firestore");

const DAY1 = Date.UTC(2026, 11, 9, 12, 0, 0);
const DAY2 = Date.UTC(2026, 11, 10, 0, 0, 1);

let db: ReturnType<typeof getFirestore>;

beforeAll(() => {
  if (getApps().length === 0) {
    initializeApp({ projectId: process.env.GCLOUD_PROJECT ?? "mindmap-rules-test" });
  }
  db = getFirestore();
});

beforeEach(async () => {
  await db.doc("system/notifyQuota").delete();
});

describe("reserveNotifySlot", () => {
  it("上限までは枠が取れ、超えたら取れない", async () => {
    const got: boolean[] = [];
    for (let i = 0; i < 5; i++) got.push(await reserveNotifySlot(db, DAY1, 3));
    expect(got).toEqual([true, true, true, false, false]);
  });

  it("同時に取りに来ても、上限を超えて枠は出ない", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => reserveNotifySlot(db, DAY1, 4)),
    );
    expect(results.filter(Boolean)).toHaveLength(4);
  });

  it("日付（UTC）が変わったら数え直す", async () => {
    for (let i = 0; i < 3; i++) await reserveNotifySlot(db, DAY1, 3);
    expect(await reserveNotifySlot(db, DAY1, 3)).toBe(false);
    expect(await reserveNotifySlot(db, DAY2, 3)).toBe(true);
  });
});
