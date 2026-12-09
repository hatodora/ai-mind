/**
 * 公開 URL の一元管理。
 *
 * sitemap・robots・OGP の絶対 URL はここから作る。独自ドメインへ移ったら
 * 環境変数 NEXT_PUBLIC_SITE_URL を設定して再ビルドするだけで切り替わる
 * （NEXT_PUBLIC_* はビルド時に埋め込まれるため、変更後は再ビルドが要る）。
 */
const DEFAULT_SITE_URL = "https://human-with-ai-mindmap.netlify.app";

// process.env.NEXT_PUBLIC_* は Next が文字列リテラルとして置換するので、
// 動的キーにせずこの書き方のまま参照する。空文字は未設定として扱う。
const raw = process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL;

/** 末尾スラッシュなしのサイト URL */
export const SITE_URL: string = raw.replace(/\/+$/, "");

/** サイト内パスを絶対 URL にする（`//` を作らない） */
export function siteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}
