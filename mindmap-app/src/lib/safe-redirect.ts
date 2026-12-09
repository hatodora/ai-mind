/**
 * 画面遷移先（?next=）を、自サイト内のパスに限る。
 *
 * 検証せずに router.replace へ渡すと、
 *   /terms/accept?next=https://evil.example
 *   /terms/accept?next=//evil.example
 * のようなリンクでログイン後に外部サイトへ飛ばせてしまう（オープンリダイレクト）。
 * フィッシングの足場に使われるので、先頭が単一の "/" のパスだけを通す。
 */
export function safeInternalPath(
  raw: string | null | undefined,
  fallback = "/",
): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) {
    return fallback;
  }
  // 制御文字・バックスラッシュは、ブラウザが "/" として解釈し直すことがある
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  try {
    // 自サイトの原点を基準に解決して、原点が変わらないことを確かめる
    const base = "https://app.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}
