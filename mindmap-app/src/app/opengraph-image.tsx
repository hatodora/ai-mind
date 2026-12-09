import { ImageResponse } from "next/og";

// 共有カード用の画像。日本語フォントを同梱していないため、文字は ASCII のみにする
// （日本語を入れると豆腐になる）。
export const alt = "Mindmap - think first, then ask AI";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#f6f5f1",
          color: "#1d1d1d",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 148,
            fontWeight: 700,
            letterSpacing: -4,
          }}
        >
          Mindmap
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 24,
            fontSize: 44,
            color: "#066e6a",
          }}
        >
          Think first. Then ask AI.
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 56,
            width: 160,
            height: 10,
            borderRadius: 5,
            background: "#0abab5",
          }}
        />
      </div>
    ),
    { ...size },
  );
}
