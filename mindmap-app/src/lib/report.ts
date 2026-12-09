import { FirebaseError } from "firebase/app";
import { doc, getDoc, setDoc, type DocumentReference } from "firebase/firestore";
import { firebaseDb } from "./firebase";

/**
 * コミュニティの通報。reports/{id} に保存され、一覧・閲覧は管理者のみ
 * （通報者は自分の通報の有無だけ get できる）。
 * ドキュメント ID を「通報者×対象」で固定してあるので、同じ対象への再通報は
 * Firestore のルール側で（上書き＝update として）拒否される。
 */

export type ReportTarget =
  | { kind: "post"; postId: string }
  | { kind: "comment"; postId: string; commentId: string };

export const REPORT_REASONS = [
  "spam",
  "harassment",
  "inappropriate",
  "personal_info",
  "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REASON_LABEL: Record<ReportReason, string> = {
  spam: "スパム・宣伝",
  harassment: "嫌がらせ・中傷",
  inappropriate: "不適切な内容",
  personal_info: "個人情報が含まれている",
  other: "その他",
};

/** 詳細の上限（Firestore rules と揃える） */
export const REPORT_DETAIL_MAX = 500;

export interface Report {
  id: string;
  targetType: "post" | "comment";
  postId: string;
  /** コメントの通報のときだけ持つ */
  commentId?: string;
  reporterUid: string;
  reason: ReportReason;
  /** 任意。空ならキー自体を持たない */
  detail?: string;
  /** 作成時は "new"。以降は管理側でのみ更新 */
  status: "new";
  createdAt: number;
}

/** ルールの `d.id == uid__postId__(post|commentId)` と同じ形 */
export function reportDocId(uid: string, t: ReportTarget): string {
  return `${uid}__${t.postId}__${t.kind === "post" ? "post" : t.commentId}`;
}

/** 前後の空白を落とし、上限で切る。切り口がサロゲートペアの途中なら片割れも落とす */
function clampDetail(raw: string): string {
  let s = raw.trim().slice(0, REPORT_DETAIL_MAX);
  const last = s.charCodeAt(s.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1);
  return s;
}

export function buildReport(
  uid: string,
  t: ReportTarget,
  reason: ReportReason,
  detail: string,
  now: number,
): Report {
  const clamped = clampDetail(detail);
  return {
    id: reportDocId(uid, t),
    targetType: t.kind,
    postId: t.postId,
    ...(t.kind === "comment" ? { commentId: t.commentId } : {}),
    reporterUid: uid,
    reason,
    ...(clamped ? { detail: clamped } : {}),
    status: "new",
    createdAt: now,
  };
}

/** 自分の通報がすでにあるか。読めない・失敗した場合は「無い」として扱う */
async function alreadyReported(ref: DocumentReference): Promise<boolean> {
  try {
    return (await getDoc(ref)).exists();
  } catch {
    return false;
  }
}

/**
 * 通報を保存する。
 * "duplicate": すでに同じ対象を通報済み。ルールは 2 回目の書き込みを
 * permission-denied で拒否するが、それだけでは「再通報」と「ルール未反映・
 * 2 要素認証の期限切れ・App Check の拒否」を区別できない。
 * 拒否されたときは自分の通報の存在を確かめ、本当にあるときだけ duplicate にする。
 * それ以外の失敗は投げ直す（通報できていないのに「通報済み」と表示しないため）。
 */
export async function submitReport(
  report: Report,
): Promise<"sent" | "duplicate"> {
  const ref = doc(firebaseDb(), "reports", report.id);
  try {
    await setDoc(ref, report);
    return "sent";
  } catch (e) {
    if (
      e instanceof FirebaseError &&
      e.code === "permission-denied" &&
      (await alreadyReported(ref))
    ) {
      return "duplicate";
    }
    throw e;
  }
}
