import { ReCaptchaEnterpriseProvider } from "firebase/app-check";

/**
 * App Check（REL-06）の確認方式。
 *
 * 鍵は Google Cloud コンソールの Fraud Defense で作った reCAPTCHA Enterprise の
 * ウェブ用の鍵。Firebase コンソールの App Check でも «reCAPTCHA Enterprise» として
 * 登録する（シークレットキーは無い）。旧来の reCAPTCHA v3（ReCaptchaV3Provider）
 * とは鍵の種類が違い、混ぜるとトークンが取れない。
 */
export function createAppCheckProvider(
  siteKey: string,
): ReCaptchaEnterpriseProvider {
  return new ReCaptchaEnterpriseProvider(siteKey);
}
