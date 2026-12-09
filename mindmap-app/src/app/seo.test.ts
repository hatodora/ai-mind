import { describe, expect, it } from "vitest";
import manifest from "./manifest";
import robots from "./robots";
import sitemap from "./sitemap";
import { siteUrl } from "@/lib/site";

describe("robots", () => {
  const r = robots();
  const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
  const disallow = rules.flatMap((x) =>
    Array.isArray(x.disallow) ? x.disallow : x.disallow ? [x.disallow] : [],
  );

  it.each([
    "/map/",
    "/settings",
    "/login",
    "/setup",
    "/join",
    "/api/",
    "/community",
    "/terms/accept",
  ])("%s をクロール対象から外す", (path) => {
    expect(disallow).toContain(path);
  });

  it("sitemap の場所を教える", () => {
    expect(r.sitemap).toBe(siteUrl("/sitemap.xml"));
  });
});

describe("sitemap", () => {
  it("公開ページ 4 件だけを返す（ログイン必須ページを含まない）", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toEqual([
      siteUrl("/"),
      siteUrl("/terms"),
      siteUrl("/privacy"),
      siteUrl("/contact"),
    ]);
  });
});

describe("manifest", () => {
  it("アプリ名・表示モード・言語を持つ", () => {
    const m = manifest();
    expect(m.name).toBe("思索 / Mindmap");
    expect(m.display).toBe("standalone");
    expect(m.lang).toBe("ja");
  });
});
