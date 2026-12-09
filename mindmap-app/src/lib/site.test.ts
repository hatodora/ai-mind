import { afterEach, describe, expect, it, vi } from "vitest";

// SITE_URL はモジュール読み込み時に env から決まるので、env ごとに再 import する
async function loadSite(env: string | undefined) {
  vi.resetModules();
  if (env === undefined) {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
  } else {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", env);
  }
  return import("./site");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("siteUrl", () => {
  it("環境変数が未設定なら本番の既定 URL に落ちる", async () => {
    const { siteUrl, SITE_URL } = await loadSite(undefined);
    expect(SITE_URL).toBe("https://human-with-ai-mindmap.netlify.app");
    expect(siteUrl("/terms")).toBe(
      "https://human-with-ai-mindmap.netlify.app/terms",
    );
  });

  it("環境変数の末尾スラッシュを落とし、// を作らない", async () => {
    const { siteUrl, SITE_URL } = await loadSite("https://example.com/");
    expect(SITE_URL).toBe("https://example.com");
    expect(siteUrl("/")).toBe("https://example.com/");
    expect(siteUrl("/terms")).toBe("https://example.com/terms");
    expect(siteUrl("/terms")).not.toContain("com//");
  });

  it("スラッシュで始まらない path にも / を補う", async () => {
    const { siteUrl } = await loadSite("https://example.com");
    expect(siteUrl("terms")).toBe("https://example.com/terms");
  });
});
