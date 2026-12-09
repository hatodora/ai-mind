import type { Metadata } from "next";
import { Noto_Sans_JP } from "next/font/google";
import localFont from "next/font/local";
import { AuthProvider } from "@/contexts/AuthContext";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { ThemeSync } from "@/components/ThemeSync";
import { TwoFactorGate } from "@/components/TwoFactorGate";
import { SITE_URL } from "@/lib/site";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme";
import "./globals.css";

const notoSansJP = Noto_Sans_JP({
  variable: "--font-noto-sans-jp",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

// 見出し用: Satoshi (Fontshare / ITF Free Font License)
const satoshi = localFont({
  variable: "--font-satoshi",
  src: [
    { path: "../fonts/Satoshi-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/Satoshi-Medium.woff2", weight: "500", style: "normal" },
    { path: "../fonts/Satoshi-Bold.woff2", weight: "700", style: "normal" },
  ],
});

const SITE_TITLE = "思索 / Mindmap — AIマインドマップ";
const SITE_DESCRIPTION =
  "人間の脳で、考えよう。行き詰まったらAIと対話して想像を膨らませよう。";

export const metadata: Metadata = {
  // OGP 画像などの相対 URL を絶対 URL にする基準
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  // canonical はここ（ルート）では指定しない。Next のメタデータは子ページへ
  // そのまま継承されるので、ここで "/" を指定すると /terms なども
  // 「ホームの複製」と申告してしまう。必要なページが個別に指定する。
  openGraph: {
    type: "website",
    locale: "ja_JP",
    siteName: "思索 / Mindmap",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image" },
  icons: {
    icon: "/favicon.ico?v=2",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // data-theme はスクリプトが描画前に書き込むので、
    // サーバの出力と食い違って当然。警告を止めておく
    <html
      lang="ja"
      suppressHydrationWarning
      className={`${notoSansJP.variable} ${satoshi.variable} h-full antialiased`}
    >
      <head>
        {/*
          最初の描画より前にテーマを確定させる（THM-02）。
          これが無いと、既定のライトで一瞬描かれてから
          ダークへ切り替わるちらつきが出る。
          同期実行が要るので next/script ではなく素の script で置く。
        */}
        <script
          dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeSync />
        {/* オフラインでもアプリの殻が立ち上がるようにする（OFL-02） */}
        <ServiceWorkerRegistrar />
        {/* オフラインの案内（OFL-03）。全画面の最上部に出す */}
        <OfflineBanner />
        <AuthProvider>
          {/* 2要素認証が済むまでコード入力へ案内する（MFA-03）。
              守り自体はセキュリティルール側にある */}
          <TwoFactorGate />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
