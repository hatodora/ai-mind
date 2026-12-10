import { describe, expect, it } from "vitest";
import {
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from "firebase/app-check";
import { createAppCheckProvider } from "./app-check";

// 鍵は Google Cloud の Fraud Defense（reCAPTCHA Enterprise）で作っている。
// 旧来の v3 用の読み込み方では、この鍵でトークンが取れず確認がすべて失敗する
describe("createAppCheckProvider", () => {
  it("reCAPTCHA Enterprise の鍵として読み込む", () => {
    const provider = createAppCheckProvider("site-key");
    expect(provider).toBeInstanceOf(ReCaptchaEnterpriseProvider);
    expect(provider).not.toBeInstanceOf(ReCaptchaV3Provider);
  });
});
