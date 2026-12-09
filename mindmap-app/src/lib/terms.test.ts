import { describe, expect, it } from "vitest";
import { TERMS_VERSION, hasAcceptedCurrentTerms } from "./terms";

// TERMS_VERSION を上げると、既存ユーザーは次回ログインで /terms/accept へ誘導される。
// その判定はここ（hasAcceptedCurrentTerms）だけで決まる。
describe("hasAcceptedCurrentTerms", () => {
  it("v2 に合意済みの既存ユーザーは、v3 の規約に再合意が必要", () => {
    expect(TERMS_VERSION).toBe(3);
    expect(hasAcceptedCurrentTerms({ termsVersion: 2 })).toBe(false);
  });

  it("現行バージョンに合意済みなら、再合意は要らない", () => {
    expect(hasAcceptedCurrentTerms({ termsVersion: TERMS_VERSION })).toBe(true);
  });

  it("バージョンの記録が無い古いプロフィールも再合意が必要", () => {
    expect(hasAcceptedCurrentTerms({})).toBe(false);
  });

  it("プロフィールが無ければ未合意として扱う", () => {
    expect(hasAcceptedCurrentTerms(null)).toBe(false);
    expect(hasAcceptedCurrentTerms(undefined)).toBe(false);
  });
});
