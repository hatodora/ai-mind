/**
 * 利用規約・プライバシーポリシーのバージョン管理（REL-03）。
 *
 * termsVersion を上げると、既存ユーザーは次回ログイン時に
 * /terms/accept へ誘導され、再合意しないと機能が使えなくなる。
 * 内容の実質的な変更（削除方針・データの扱い・年齢制限等）があるときのみ上げる。
 */
/**
 * 変更履歴:
 *  v1 (2026-07-24) 初版
 *  v2 (2026-07-28) REL-10/REL-09 に伴い、利用状況の計測（Google Analytics）と
 *                  エラー情報の収集（Sentry）をプライバシーポリシーに追記。
 *                  外部委託先も実態に合わせて更新（Netlify を追加）。
 *                  データの取り扱いが変わるため再合意を求める。
 *  v3 (2026-12-09) 海外のサーバーでの処理（外国にある第三者への提供）、Resend
 *                  （メール送信）、通報・お問い合わせの扱いをポリシーに追記。
 *                  規約に投稿の通報と対応を追記。再合意を求める。
 *  v4 (2026-12-10) 法務レビューへの対応。海外移転（提供先・国・制度・措置を表で明記、
 *                  登録時の同意と16歳未満の保護者同意）、通報記録の保管期間（退会後1年、
 *                  通報者IDを外す）と通報者の非開示、削除の例外、免責（軽過失に限り
 *                  上限1万円）。再合意を求める（16歳未満は保護者の同意も）。
 */
export const TERMS_VERSION = 4;

/** 表示に使う最終改定日（`YYYY年M月D日`） */
export const TERMS_EFFECTIVE_DATE = "2026年12月10日";

/** 運営者名（利用規約・プライバシーポリシー冒頭に表示） */
export const OPERATOR_NAME = "思索 / Mindmap 運営";

/** サービスの対象年齢（下限） */
export const MIN_SERVICE_AGE = 5;

/**
 * この年齢未満は、規約・ポリシー（海外移転を含む）への同意に保護者の同意が要る。
 * 令和8年改正個人情報保護法（16歳未満は法定代理人を同意の相手とする）に先行して対応。
 */
export const GUARDIAN_CONSENT_AGE = 16;

/** 保護者の同意が要る年齢か。年齢が分からない（誕生日未入力）あいだは false */
export function needsGuardianConsent(age: number | null): boolean {
  return age !== null && age < GUARDIAN_CONSENT_AGE;
}

/** プロフィールに残す、規約への同意の記録 */
export interface ConsentRecord {
  termsVersion?: number;
  termsAcceptedAt?: number;
  /** 16歳未満の利用者が、保護者の同意を得て規約に同意した日時 */
  guardianConsentAt?: number;
}

/**
 * プロフィール保存（全置換）で書く、同意の記録を組み立てる。
 * - 今回同意したら版と日時を更新。保護者の同意つきならその日時も記録する
 * - 同意を伴わない保存では、前の記録をそのまま引き継ぐ（落とすと消える）
 * - 値の無い項目は持たない（Firestore は undefined を保存できない）
 */
export function consentFields(
  input: { acceptedTermsVersion?: number; guardianConsented?: boolean },
  profile: ConsentRecord | null | undefined,
  now: number,
): ConsentRecord {
  const accepted = input.acceptedTermsVersion !== undefined;
  const termsVersion = input.acceptedTermsVersion ?? profile?.termsVersion;
  const termsAcceptedAt = accepted ? now : profile?.termsAcceptedAt;
  const guardianConsentAt =
    accepted && input.guardianConsented ? now : profile?.guardianConsentAt;
  return {
    ...(termsVersion !== undefined ? { termsVersion } : {}),
    ...(termsAcceptedAt !== undefined ? { termsAcceptedAt } : {}),
    ...(guardianConsentAt !== undefined ? { guardianConsentAt } : {}),
  };
}

/** プロフィールが現行の利用規約に合意済みか */
export function hasAcceptedCurrentTerms(profile: {
  termsVersion?: number;
} | null | undefined): boolean {
  if (!profile) return false;
  return (profile.termsVersion ?? 0) >= TERMS_VERSION;
}
