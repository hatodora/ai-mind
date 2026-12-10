import { describe, expect, it } from "vitest";
import {
  GUARDIAN_CONSENT_AGE,
  TERMS_VERSION,
  ageInJapan,
  consentFields,
  missingGuardianConsent,
  hasAcceptedCurrentTerms,
  needsGuardianConsent,
} from "./terms";

// TERMS_VERSION を上げると、既存ユーザーは次回ログインで /terms/accept へ誘導される。
// その判定はここ（hasAcceptedCurrentTerms）だけで決まる。
describe("hasAcceptedCurrentTerms", () => {
  it("v3 に合意済みの既存ユーザーは、v4 の規約に再合意が必要", () => {
    expect(TERMS_VERSION).toBe(4);
    expect(hasAcceptedCurrentTerms({ termsVersion: 3 })).toBe(false);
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

// 16 歳未満は、規約・ポリシー（海外移転を含む）への同意に保護者の同意が要る。
// 自己申告のチェックだが、境界はここだけで決まる
describe("needsGuardianConsent", () => {
  it("境界は 16 歳", () => {
    expect(GUARDIAN_CONSENT_AGE).toBe(16);
  });

  it("15 歳以下は保護者の同意が要る", () => {
    expect(needsGuardianConsent(15)).toBe(true);
    expect(needsGuardianConsent(5)).toBe(true);
  });

  it("16 歳ちょうどからは要らない", () => {
    expect(needsGuardianConsent(16)).toBe(false);
    expect(needsGuardianConsent(40)).toBe(false);
  });

  it("年齢が分からない（誕生日未入力）あいだは判定しない", () => {
    expect(needsGuardianConsent(null)).toBe(false);
  });
});

// プロフィール保存は全置換。規約まわりの記録（版・同意日時・保護者同意日時）を
// どう組み立てるかはここで決まる。落とすと、保存のたびに同意の記録が消える
describe("consentFields", () => {
  const NOW = 1_000;
  const prev = { termsVersion: 4, termsAcceptedAt: 100, guardianConsentAt: 111 };

  it("同意を伴わない通常の保存では、既存の記録をそのまま引き継ぐ", () => {
    expect(consentFields({}, prev, NOW)).toEqual(prev);
  });

  it("保護者の同意つきで同意したら、3 つとも今の日時で記録する", () => {
    expect(
      consentFields({ acceptedTermsVersion: 4, guardianConsented: true }, null, NOW),
    ).toEqual({ termsVersion: 4, termsAcceptedAt: NOW, guardianConsentAt: NOW });
  });

  it("保護者の同意なしで同意したら（16歳以上）、保護者同意の日時は前のまま", () => {
    expect(consentFields({ acceptedTermsVersion: 5 }, prev, NOW)).toEqual({
      termsVersion: 5,
      termsAcceptedAt: NOW,
      guardianConsentAt: 111,
    });
  });

  it("同意していないのに保護者の同意だけを記録することはない", () => {
    expect(consentFields({ guardianConsented: true }, null, NOW)).toEqual({});
  });

  it("記録が何も無ければ項目自体を持たない（Firestore は undefined を保存できない）", () => {
    expect(consentFields({}, null, NOW)).toEqual({});
  });
});

// 保護者同意の年齢判定は、画面とルールで同じ «日本時間の満年齢» を使う。
// 端末の時刻（ブラウザ）と UTC（ルール）がずれると、16 歳の誕生日の 0〜9 時に
// 画面はチェックを出さず、ルールは記録を求めて、登録できなくなる
describe("ageInJapan", () => {
  it("日本時間で誕生日を迎えた瞬間に歳をとる（UTC ではまだ前日）", () => {
    // 2026-12-10 00:30 JST = 2026-12-09 15:30 UTC
    expect(ageInJapan("2010-12-10", new Date("2026-12-09T15:30:00Z"))).toBe(16);
  });

  it("日本時間で前日の 23:59 なら、まだ 15 歳", () => {
    expect(ageInJapan("2010-12-10", new Date("2026-12-09T14:59:00Z"))).toBe(15);
  });

  it("形式の不正な誕生日は null", () => {
    expect(ageInJapan("2010/12/10", new Date("2026-12-09T15:30:00Z"))).toBeNull();
  });
});

// 設定画面で誕生日を 16 歳未満に直すとき、保護者の同意の記録が無ければ取り直す
// （無いまま保存するとルールが拒否する）
describe("missingGuardianConsent", () => {
  it("16 歳未満で、記録が無ければ取り直しが要る", () => {
    expect(missingGuardianConsent({ termsVersion: 4 }, 15)).toBe(true);
  });

  it("記録があれば要らない", () => {
    expect(missingGuardianConsent({ termsVersion: 4, guardianConsentAt: 1 }, 15)).toBe(false);
  });

  it("16 歳以上・年齢不明なら要らない", () => {
    expect(missingGuardianConsent({ termsVersion: 4 }, 16)).toBe(false);
    expect(missingGuardianConsent({ termsVersion: 4 }, null)).toBe(false);
  });
});
