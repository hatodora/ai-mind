import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "思索 / Mindmap",
    short_name: "思索",
    description:
      "人間の脳で、考えよう。行き詰まったらAIと対話して想像を膨らませよう。",
    start_url: "/",
    display: "standalone",
    lang: "ja",
    background_color: "#ffffff",
    theme_color: "#0abab5",
    icons: [
      {
        src: "/favicon.ico?v=2",
        sizes: "any",
        type: "image/x-icon",
      },
    ],
  };
}
