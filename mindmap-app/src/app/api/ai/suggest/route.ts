import { NextResponse } from "next/server";
import { getModel } from "@/lib/groq";
import {
  AGE_GUIDES,
  PERSONA_HINTS,
  asAgeBand,
  asPersonality,
} from "@/lib/ai-persona";
import {
  MAX_LABEL_LEN,
  MAX_THEME_LEN,
  asBoundedString,
  asNodeList,
  asSuggestions,
} from "@/lib/ai-validate";
import { allowRequest, clientIp } from "@/lib/rate-limit";
import { publicAiDisabledResponse } from "@/lib/ai-guard";

export const runtime = "nodejs";

interface NodeContext {
  id: string;
  label: string;
  role: string;
  parentId?: string | null;
}

interface RequestBody {
  theme: string;
  selectedNodeLabel: string;
  contextNodes: NodeContext[];
  ageBand?: string;
  personality?: string;
}

const SYSTEM_PROMPT = `あなたはユーザーの思考をサポートするマインドマップの相棒です。

ルール:
- ユーザーが主役。あなたはサポート役に徹する
- 提案は必ず日本語、日常語を使う（カタカナ語・専門用語は避ける）
- 1ターンで提案するノードは2〜3個
- 提案は短いフレーズ（10〜20文字程度）
- ユーザーがすでに書いたアイデアと重複しない
- 「意識高い系コンサル」のような抽象論や横文字を使わない

出力は必ず以下のJSON配列のみ。前後に説明文を書かないこと:
["提案1", "提案2", "提案3"]`;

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
    // 認証なしで叩ける経路のため、型・長さ・件数を必ず検証する
    const theme = asBoundedString(body.theme, MAX_THEME_LEN);
    const selectedNodeLabel = asBoundedString(
      body.selectedNodeLabel,
      MAX_LABEL_LEN,
    );
    if (!theme || !selectedNodeLabel) {
      return NextResponse.json(
        { error: "リクエストが不正です" },
        { status: 400 },
      );
    }
    const contextNodes = asNodeList(body.contextNodes);
    // 年齢帯・人格（UP-06 / UP-04）。提案は現行品質を保ちつつ薄く反映する
    const ageBand = asAgeBand(body.ageBand);
    const personality = asPersonality(body.personality);

    const userNodes = contextNodes
      .filter((n) => n.role !== "root")
      .map((n) => `- ${n.label}（${n.role === "user" ? "ユーザー" : "AI"}）`)
      .join("\n");

    const prompt = `${SYSTEM_PROMPT}

読み手について: ${AGE_GUIDES[ageBand]}
言葉選びのヒント: ${PERSONA_HINTS[personality]}

中心テーマ: ${theme}
今ユーザーが選択しているノード: ${selectedNodeLabel}

これまでのマップ全体:
${userNodes || "（まだ何もない）"}

選択ノード「${selectedNodeLabel}」から派生する次のアイデアを2〜3個、JSON配列で返してください。`;

    const model = getModel();
    const result = await model.generateContent(prompt);
    const text = result.response.text().trim();

    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      return NextResponse.json(
        { error: "AI応答の解析に失敗しました" },
        { status: 500 },
      );
    }

    // 文字列配列であることを検証（オブジェクト混入や空応答はエラーにする）
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      return NextResponse.json(
        { error: "AI応答の解析に失敗しました" },
        { status: 500 },
      );
    }
    const suggestions = asSuggestions(parsed);
    if (suggestions.length === 0) {
      return NextResponse.json(
        { error: "AIから提案を得られませんでした" },
        { status: 500 },
      );
    }
    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error("[api/ai/suggest]", error);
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
