import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/**
 * ログインが要るページ・API・認証まわりはクロール対象から外す。
 * 公開しているのはトップと規約・ポリシー・お問い合わせだけ。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/map/",
        "/settings",
        "/login",
        "/setup",
        "/join",
        "/api/",
        "/community",
        "/terms/accept",
      ],
    },
    sitemap: siteUrl("/sitemap.xml"),
  };
}
