"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
  REASON_LABEL,
  REPORT_DETAIL_MAX,
  REPORT_REASONS,
  type ReportReason,
  type ReportTarget,
  buildReport,
  submitReport,
} from "@/lib/report";

/**
 * 投稿・コメントの通報ダイアログ。
 * 同じ対象を再度通報したときは「通報済み」と伝える（保存は Firestore のルールが 2 回目を拒否する）。
 */
export function ReportDialog({
  target,
  onClose,
}: {
  target: ReportTarget;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<"sent" | "duplicate" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 連打で二重に送らないための同期ガード（state は次の描画まで古いまま）
  const inFlight = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !inFlight.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!user) return null;

  const handleSubmit = async () => {
    if (!reason || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    try {
      const report = buildReport(user.uid, target, reason, detail, Date.now());
      setResult(await submitReport(report));
    } catch (e) {
      console.error("通報に失敗しました", e);
      setError("通報できませんでした。通信環境を確認してもう一度お試しください");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const label = target.kind === "post" ? "投稿" : "コメント";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-5"
      onClick={sending ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${label}を通報`}
        className="anim-float-up flex max-h-[85vh] w-full max-w-md flex-col rounded-[16px] border border-line bg-card p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {result ? (
          <>
            <div className="mb-1 font-display text-lg font-bold">
              {result === "sent" ? "通報しました" : "通報済みです"}
            </div>
            <p className="mb-5 text-xs leading-relaxed text-muted">
              {result === "sent"
                ? "通報しました。確認のうえ対応します"
                : "この内容はすでに通報済みです。確認のうえ対応します"}
            </p>
            <button
              onClick={onClose}
              className="btn-lift btn-primary py-3 text-[13px]"
            >
              閉じる
            </button>
          </>
        ) : (
          <>
            <div className="mb-1 font-display text-lg font-bold">
              この{label}を通報
            </div>
            <p className="mb-4 text-xs leading-relaxed text-muted">
              規約に反すると思う理由を選んでください。内容は運営だけが確認します。
            </p>

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <fieldset className="mb-4">
                <legend className="mb-1.5 text-[13px] font-bold">理由</legend>
                <div className="space-y-1.5">
                  {REPORT_REASONS.map((r) => (
                    <label
                      key={r}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px] transition-colors ${
                        reason === r
                          ? "border-accent/60 bg-tint-accent-strong text-ink"
                          : "border-line bg-page text-muted hover:text-ink"
                      }`}
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={r}
                        checked={reason === r}
                        onChange={() => setReason(r)}
                        className="accent-[var(--accent)]"
                      />
                      {REASON_LABEL[r]}
                    </label>
                  ))}
                </div>
              </fieldset>

              <label
                htmlFor="report-detail"
                className="mb-1.5 block text-[13px] font-bold"
              >
                詳細
                <span className="ml-1.5 font-normal text-placeholder">
                  （任意）
                </span>
              </label>
              <textarea
                id="report-detail"
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                maxLength={REPORT_DETAIL_MAX}
                placeholder="どこが問題か、わかる範囲で…"
                rows={3}
                className="mb-1.5 w-full resize-none rounded-[12px] border border-line bg-page px-4 py-3 text-[14px] text-ink outline-none ring-accent/40 transition-shadow placeholder:text-placeholder focus:border-accent/60 focus:ring-2"
              />
              <p className="mb-2 text-right text-[10px] text-placeholder">
                {detail.length} / {REPORT_DETAIL_MAX}
              </p>
            </div>

            {error && (
              <div className="mb-3 mt-2 rounded-[10px] bg-tint-danger px-3.5 py-2.5 text-xs text-danger">
                {error}
              </div>
            )}

            <div className="mt-3 flex gap-2">
              <button
                onClick={() => void handleSubmit()}
                disabled={!reason || sending}
                className="btn-lift btn-primary flex-1 py-3 text-[13px] disabled:opacity-40"
              >
                {sending ? "送信中…" : "通報する"}
              </button>
              <button
                onClick={onClose}
                disabled={sending}
                className="btn-lift btn-secondary flex-1 py-3 text-[13px] !text-muted disabled:opacity-40"
              >
                やめる
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
