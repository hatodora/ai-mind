import { describe, expect, it } from "vitest";
import { safeInternalPath } from "./safe-redirect";

describe("safeInternalPath", () => {
  it("自サイト内のパスはそのまま通す", () => {
    expect(safeInternalPath("/")).toBe("/");
    expect(safeInternalPath("/map/abc")).toBe("/map/abc");
    expect(safeInternalPath("/contact?x=1#top")).toBe("/contact?x=1#top");
  });

  it("未指定・空は既定へ", () => {
    expect(safeInternalPath(null)).toBe("/");
    expect(safeInternalPath(undefined)).toBe("/");
    expect(safeInternalPath("")).toBe("/");
    expect(safeInternalPath("", "/home")).toBe("/home");
  });

  it("外部サイトへ飛ばす形はすべて既定へ落とす", () => {
    for (const bad of [
      "https://evil.example",
      "http://evil.example/x",
      "//evil.example",
      "///evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "evil.example",
      "map/abc", // 先頭が "/" でない
      "/\t/evil.example",
      "/\n/evil.example",
      " //evil.example",
    ]) {
      expect(safeInternalPath(bad), bad).toBe("/");
    }
  });

  it("極端に長い値は拒否する", () => {
    expect(safeInternalPath("/" + "a".repeat(3000))).toBe("/");
  });
});
