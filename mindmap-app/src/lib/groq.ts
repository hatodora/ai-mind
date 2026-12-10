import Groq from "groq-sdk";

/**
 * 未ログイン用の AI 経路（/api/ai/*・本番では閉じている）で使うモデル。
 * 本番の経路（Cloud Functions）は functions/src/ai-prompt.ts の MODEL_NAME。
 * llama-3.3-70b-versatile は Groq で 2026-08-16 に提供終了した。
 */
export const MODEL_NAME = "openai/gpt-oss-120b";

export function getModel() {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GROQ_API_KEY が設定されていません。.env.local を確認してください。",
    );
  }
  const client = new Groq({ apiKey });

  return {
    async generateContent(prompt: string) {
      const completion = await client.chat.completions.create({
        model: MODEL_NAME,
        messages: [{ role: "user", content: prompt }],
        // 出力の長さに上限を付け、考える過程は返させない
        max_completion_tokens: 2048,
        reasoning_effort: "low",
        include_reasoning: false,
      });
      const content = completion.choices[0]?.message?.content ?? "";
      return {
        response: {
          text: () => content,
        },
      };
    },
  };
}
