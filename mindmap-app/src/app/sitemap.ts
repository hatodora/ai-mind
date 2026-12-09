import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/** 誰でも開ける 4 ページだけ。ログイン必須のページは載せない。 */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/terms", "/privacy", "/contact"].map((path) => ({
    url: siteUrl(path),
  }));
}
