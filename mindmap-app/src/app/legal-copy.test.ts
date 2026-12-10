/**
 * 利用規約・プライバシーポリシーの文面の検査（法務レビュー 2026-12-10 への対応）。
 * ページはサーバーコンポーネントの静的な文面なので、ソースをそのまま読んで確かめる。
 * 守るもの: 未確定の「要確認」を公開しない／旧来の «利用したら同意とみなす» を残さない／
 * レビューで必要とされた記載（事業者・国・措置・通報・免責）が消えていない。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TERMS_VERSION } from "@/lib/terms";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const privacy = read("privacy/page.tsx");
const terms = read("terms/page.tsx");

describe("公開する条文", () => {
  it("「要確認」を残さない", () => {
    expect(privacy).not.toContain("要確認");
    expect(terms).not.toContain("要確認");
  });

  it("海外移転は «利用したら同意とみなす» ではなく、登録時の同意による", () => {
    expect(privacy).not.toContain("利用することにより");
    expect(privacy).toContain("アカウント登録時に本条を確認のうえで同意をいただきます");
    expect(privacy).toContain("保護者の方の同意をいただきます");
  });

  it("海外移転の提供先・国・措置と、外国の制度の情報を載せる", () => {
    for (const s of [
      "Google LLC",
      "Groq, Inc.",
      "Netlify, Inc.",
      "Functional Software, Inc.",
      "Plus Five Five, Inc.",
      "Groq Data Processing Addendum",
      "外国における個人情報の保護に関する制度等の調査",
    ]) {
      expect(privacy).toContain(s);
    }
  });

  it("AI に送らないものは «氏名・メールアドレス» と事実だけを書く", () => {
    expect(privacy).not.toContain("個人を特定する情報は AI プロバイダに送信しません");
    expect(privacy).toContain("氏名・メールアドレスは AI プロバイダに送信しません");
  });

  it("通報者の情報は開示せず、記録は退会から 1 年で削除する", () => {
    expect(privacy).toContain(
      "法令に基づく場合を除き、通報の対象となった利用者を含む第三者に開示しません",
    );
    expect(privacy).toContain("アカウント削除後 1 年間保管したのち削除します");
    expect(privacy).not.toContain("匿名化しての残存もありません");
  });

  it("利用目的に規約違反への対応がある", () => {
    expect(privacy).toContain("利用規約への違反への対応・コミュニティの安全確保");
  });

  it("免責は軽過失に限り、上限は 1 万円", () => {
    expect(terms).not.toContain("法令上許容される最大限の範囲で責任を負いません");
    expect(terms).not.toContain("当方は責任を負わないものとします");
    expect(terms).toContain("故意または重大な過失がある場合を除き");
    expect(terms).toContain("1 万円を上限とします");
  });

  it("規約・ポリシーの変更は «使い続けたら同意とみなす» ではなく、再同意による", () => {
    expect(terms).not.toContain("同意したものとみなします");
    expect(privacy).not.toContain("同意したものとみなします");
    expect(terms).toContain("同意いただくまでは本サービスの機能をご利用いただけません");
    expect(privacy).toContain("次回ログイン時に変更後の本ポリシーへの同意をいただきます");
  });

  it("Google に送る情報に、計測の識別子・IP アドレス・端末情報と運営宛ての通知メールを含める", () => {
    expect(privacy).toContain("Google Analytics の Cookie による識別子");
    expect(privacy).toContain("運営宛ての通知メール（お問い合わせ・通報の内容と連絡先）");
    expect(privacy).toContain(
      "Google には Cookie による識別子、IP アドレス、端末・ブラウザの情報が送られます",
    );
  });

  it("運営宛ての通知メールの受信先（Gmail）を明記する", () => {
    expect(privacy).not.toContain("外部の事業者が提供するメールサービスで受け取っています");
    expect(privacy).toContain("Google LLC（米国）の Gmail で受け取っています");
  });

  it("開示等の請求には、運営者の氏名と住所も答える（個人情報保護法 32 条）", () => {
    expect(privacy).not.toContain("遅滞なく運営者名を含めて回答します");
    expect(privacy).toContain("運営者の氏名・住所を含めて回答します");
  });

  it("規約の版は 5", () => {
    expect(TERMS_VERSION).toBe(5);
  });
});
