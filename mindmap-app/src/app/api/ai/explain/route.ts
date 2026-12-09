import { NextResponse } from "next/server";
import { getModel } from "@/lib/groq";
import { asAgeBand, asPersonality, personaAgeBlock } from "@/lib/ai-persona";
import {
  MAX_LABEL_LEN,
  MAX_THEME_LEN,
  asBoundedString,
} from "@/lib/ai-validate";
import { allowRequest, clientIp } from "@/lib/rate-limit";
import { publicAiDisabledResponse } from "@/lib/ai-guard";

export const runtime = "nodejs";

interface RequestBody {
  label: string;
  theme: string;
  ageBand?: string;
  personality?: string;
}

export async function POST(req: Request) {
  // 本番では未認証の AI 経路を閉じる（REL-06）。最初に判定する
  const disabled = publicAiDisabledResponse();
  if (disabled) return disabled;
  // 認証なし経路のためIP単位で連打を抑える（SEC-04）。検証より先に判定する
  if (!allowRequest(clientIp(req))) {
    return NextResponse.json(
      { error: "リクエストが多すぎます。しばらく待ってからお試しください" },
      { status: 429 },
    );
  }
  try {
    const body = (await req.json()) as RequestBody;
    // 認証なしで叩ける経路のため、型・長さを必ず検証する
    const label = asBoundedString(body.label, MAX_LABEL_LEN);
    const theme = asBoundedString(body.theme, MAX_THEME_LEN);
    if (!label || !theme) {
      return NextResponse.json(
        { error: "リクエストが不正です" },
        { status: 400 },
      );
    }
    // 年齢帯・人格（UP-06 / UP-04）で語り口を切り替える
    const ageBand = asAgeBand(body.ageBand);
    const personality = asPersonality(body.personality);

    const prompt = `${personaAgeBlock(personality, ageBand)}

マインドマップで「${theme}」というテーマについて考えています。
そのなかの「${label}」というキーワードについて、2〜3文で説明してください。
身近な例えを入れると伝わりやすくなります。出力は説明文のみ。前置きは不要です。`;

    const model = getModel();
    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();

    return NextResponse.json({ explanation: text });
  } catch (error) {
    console.error("[api/ai/explain]", error);
    return NextResponse.json(
      {
        // 内部の例外メッセージ（設定漏れ・SDK のエラー文など）は本番では返さない。
        // 原因は上の console.error で手元に残している
        error:
          process.env.NODE_ENV !== "production" && error instanceof Error
            ? error.message
            : "AIとの通信に失敗しました。少し時間をおいてお試しください",
      },
      { status: 500 },
    );
  }
}
