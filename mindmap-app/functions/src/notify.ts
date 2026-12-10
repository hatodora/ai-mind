/**
 * 管理者へのメール通知。
 *
 * お問い合わせ（inquiries）と通報（reports）が作られたことを、運営者のメールに知らせる。
 * 管理画面がまだ無いので、「届いたことに気づける」ことが目的で、内容の確認は
 * Firestore コンソールで行う。そのため本文には冒頭だけを載せる。
 *
 * 守っていること:
 *  - 送信者のメールアドレスや通報者の UID は載せない（メールは転送・保管されうる）
 *  - 本文は冒頭 100 文字だけ。HTML は必ずエスケープする（本文は利用者の入力）
 *  - 通知先が未設定でも、送信に失敗しても、例外にしない。
 *    トリガーが例外で終わると再試行されて、同じ通知が何度も飛びかねないため
 *  - 1 日に送る通知メールの数に上限を設ける。2 要素認証の確認コードと同じ
 *    Resend アカウントを使うので、問い合わせ・通報を大量に作られて送信枠を
 *    食い尽くされると、利用者がログインできなくなる
 */
import { logger } from "firebase-functions";
import type { Firestore } from "firebase-admin/firestore";
import { sendMail, type MailMessage } from "./mail";
import { reportError } from "./observability";
import { DELETED_REPORT_PREFIX } from "./reports";

const SUBJECT_PREFIX = "【思索 / Mindmap 管理】";
const EXCERPT_MAX = 100;
const DEFAULT_SITE_URL = "https://human-with-ai-mindmap.netlify.app";

type Send = (m: MailMessage) => Promise<void>;
/** 通知を 1 通送る枠を確保する。取れなければ false */
export type Reserve = () => Promise<boolean>;

const DEFAULT_DAILY_LIMIT = 30;

/** 1 日（UTC）に送る通知メールの上限。環境変数 ADMIN_NOTIFY_DAILY_LIMIT で変える */
export function notifyDailyLimit(): number {
  const n = Number(process.env.ADMIN_NOTIFY_DAILY_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT;
}

/**
 * 通知メールの枠を 1 つ確保する（system/notifyQuota。クライアントからは読み書き不可）。
 * 通知は 1 日数通の想定なので、1 ドキュメントのトランザクションで正確に数える
 * （同時に何件来ても上限を超えない）。日付（UTC）が変わったら数え直す。
 */
export async function reserveNotifySlot(
  db: Firestore,
  now: number,
  limit: number,
): Promise<boolean> {
  const ref = db.doc("system/notifyQuota");
  const today = new Date(now).toISOString().slice(0, 10);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data()! : {};
    const count = d.dayKey === today ? ((d.count as number) ?? 0) : 0;
    if (count >= limit) return false;
    tx.set(ref, { dayKey: today, count: count + 1 });
    return true;
  });
}

const allowAll: Reserve = async () => true;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 冒頭 EXCERPT_MAX 文字。サロゲートペアを割らないよう、文字（コードポイント）単位で数える */
function excerpt(s: string): string {
  const chars = Array.from(s);
  return chars.length > EXCERPT_MAX
    ? `${chars.slice(0, EXCERPT_MAX).join("")}…`
    : s;
}

/** 件名用。改行を残すとヘッダに別の行を差し込まれうるので 1 行にする */
function oneLine(s: string, max = 40): string {
  return Array.from(s.replace(/[\r\n]+/g, " ")).slice(0, max).join("");
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

function htmlBody(lines: { label: string; value: string }[], body?: string) {
  const rows = lines
    .map(
      (l) =>
        `<p style="margin:0 0 4px;font-size:13px"><span style="color:#6b6f63">${escapeHtml(l.label)}</span> ${escapeHtml(l.value)}</p>`,
    )
    .join("\n  ");
  const quote = body
    ? `\n  <p style="margin:16px 0 0;padding:12px;background:#f4f3ee;border-radius:8px;font-size:14px;white-space:pre-wrap">${escapeHtml(body)}</p>`
    : "";
  return `
<div style="font-family:system-ui,-apple-system,'Hiragino Sans','Noto Sans JP',sans-serif;line-height:1.8;color:#24261f">
  ${rows}${quote}
</div>`.trim();
}

export function inquiryNotifyMail(
  to: string,
  inq: { id: string; category: string; message: string },
): MailMessage {
  const body = excerpt(inq.message);
  const text = [
    "お問い合わせが届きました。",
    `カテゴリ: ${inq.category}`,
    `ID: ${inq.id}`,
    "",
    body,
    "",
    `全文は Firebase コンソールの Firestore → inquiries/${inq.id} で確認してください。`,
  ].join("\n");
  return {
    to,
    subject: `${SUBJECT_PREFIX}お問い合わせ（${oneLine(inq.category)}）`,
    text,
    html: htmlBody(
      [
        { label: "お問い合わせが届きました。", value: "" },
        { label: "カテゴリ:", value: inq.category },
        { label: "ID:", value: inq.id },
      ],
      body,
    ),
  };
}

export function reportNotifyMail(
  to: string,
  // id は通報者の UID を含む（`uid__postId__…`）ので、本文には載せない。
  // 対象は投稿へのリンク・コメント ID・理由で特定できる
  rep: {
    id: string;
    targetType: string;
    postId: string;
    commentId?: string;
    reason: string;
    detail?: string;
  },
  siteUrl: string,
): MailMessage {
  const link = `${siteUrl.replace(/\/+$/, "")}/community/${encodeURIComponent(rep.postId)}`;
  const body = rep.detail ? excerpt(rep.detail) : "";
  const text = [
    "コミュニティの通報が届きました。",
    `対象: ${rep.targetType === "comment" ? "コメント" : "投稿"}`,
    `理由: ${rep.reason}`,
    ...(rep.commentId ? [`コメント ID: ${rep.commentId}`] : []),
    `投稿: ${link}`,
    ...(body ? ["", body] : []),
    "",
    "対応は Firebase コンソールで行ってください（SECURITY_PRODUCTION.md 5-3）。",
  ].join("\n");
  return {
    to,
    subject: `${SUBJECT_PREFIX}通報（${oneLine(rep.reason)}）`,
    text,
    html: htmlBody(
      [
        { label: "コミュニティの通報が届きました。", value: "" },
        {
          label: "対象:",
          value: rep.targetType === "comment" ? "コメント" : "投稿",
        },
        { label: "理由:", value: rep.reason },
        ...(rep.commentId
          ? [{ label: "コメント ID:", value: rep.commentId }]
          : []),
        { label: "投稿:", value: link },
      ],
      body || undefined,
    ),
  };
}

/** 通知先が無ければ警告だけ、送信が失敗すれば記録だけして、必ず正常に終わる */
async function deliver(
  fn: string,
  id: string,
  build: (to: string) => MailMessage,
  send: Send,
  to: string | undefined,
  reserve: Reserve,
): Promise<void> {
  const addr = to?.trim();
  if (!addr) {
    logger.warn(`[${fn}] ADMIN_NOTIFY_EMAIL が未設定のため、通知メールは送りません`);
    return;
  }
  try {
    if (!(await reserve())) {
      // 内容は Firestore に残っているので、コンソールで確認できる
      logger.warn(
        `[${fn}] 通知メールの 1 日の上限（${notifyDailyLimit()} 通）に達したため送りません`,
        { id },
      );
      return;
    }
    await send(build(addr));
  } catch (e) {
    // 内容（利用者の入力）は渡さず、ID だけ残す
    await reportError(e, { fn, extra: { id } });
  }
}

export async function notifyInquiry(
  data: Record<string, unknown> | undefined,
  send: Send = sendMail,
  to: string | undefined = process.env.ADMIN_NOTIFY_EMAIL,
  reserve: Reserve = allowAll,
): Promise<void> {
  if (!data) {
    logger.warn("[notifyInquiry] ドキュメントのデータがありません");
    return;
  }
  const inq = {
    id: str(data.id),
    category: str(data.category),
    message: str(data.message),
  };
  await deliver("notifyInquiry", inq.id, (addr) => inquiryNotifyMail(addr, inq), send, to, reserve);
}

export async function notifyReport(
  data: Record<string, unknown> | undefined,
  send: Send = sendMail,
  to: string | undefined = process.env.ADMIN_NOTIFY_EMAIL,
  siteUrl: string = process.env.SITE_URL || DEFAULT_SITE_URL,
  reserve: Reserve = allowAll,
): Promise<void> {
  if (!data) {
    logger.warn("[notifyReport] ドキュメントのデータがありません");
    return;
  }
  // 退会時に通報者 ID を外して移した通報（reports.ts）も作成トリガーを通るが、
  // 新しい通報ではないので通知しない（1 日の枠も使わない）
  if (
    str(data.id).startsWith(DELETED_REPORT_PREFIX) ||
    data.reporterDeletedAt !== undefined
  ) {
    return;
  }
  const rep = {
    id: str(data.id),
    targetType: str(data.targetType),
    postId: str(data.postId),
    commentId: str(data.commentId) || undefined,
    reason: str(data.reason),
    detail: str(data.detail) || undefined,
  };
  await deliver("notifyReport", rep.id, (addr) => reportNotifyMail(addr, rep, siteUrl), send, to, reserve);
}
