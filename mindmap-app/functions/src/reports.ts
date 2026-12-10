/**
 * 退会した利用者の通報記録の扱い（プライバシーポリシー第6条）。
 *
 *  - 退会すると、通報の記録から通報者のアカウント ID を取り除く。
 *    通報の文書 ID は `${通報者uid}__${postId}__…` なので、中身だけでなく ID からも
 *    消すために、`deleted__<自動ID>` の新しい文書へ移して元を消す。
 *  - 取り除いた記録は、不正利用への対応のため退会から 1 年保管し、その後削除する
 *    （毎日 purgeReports が実行）。
 *  - 現役の利用者の通報は、ここでは消さない。
 */
import type { Firestore } from "firebase-admin/firestore";

/** 退会から通報記録を削除するまでの期間（1 年） */
export const REPORT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

/** 通報者 ID を取り除いた通報の文書 ID の接頭辞 */
export const DELETED_REPORT_PREFIX = "deleted__";

/** 1 回の batch に積む件数（移動は set + delete の 2 操作。上限 500 操作） */
const CHUNK = 200;

/**
 * uid が送った通報をすべて、通報者 ID を外した文書へ移す。移した件数を返す。
 * 再実行しても、すでに移したものは reporterUid を持たないので対象にならない。
 */
export async function anonymizeReportsOf(
  db: Firestore,
  uid: string,
  now: number,
): Promise<number> {
  const snap = await db.collection("reports").where("reporterUid", "==", uid).get();
  for (let i = 0; i < snap.docs.length; i += CHUNK) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + CHUNK)) {
      const { reporterUid: _drop, ...rest } = d.data();
      void _drop;
      const ref = db.doc(
        `reports/${DELETED_REPORT_PREFIX}${db.collection("reports").doc().id}`,
      );
      batch.set(ref, { ...rest, id: ref.id, reporterDeletedAt: now });
      batch.delete(d.ref);
    }
    await batch.commit();
  }
  return snap.size;
}

/** 退会から 1 年を過ぎた通報記録を削除する。削除した件数を返す */
export async function purgeExpiredReports(
  db: Firestore,
  now: number,
): Promise<number> {
  const snap = await db
    .collection("reports")
    .where("reporterDeletedAt", "<", now - REPORT_RETENTION_MS)
    .get();
  for (let i = 0; i < snap.docs.length; i += CHUNK * 2) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + CHUNK * 2)) batch.delete(d.ref);
    await batch.commit();
  }
  return snap.size;
}
