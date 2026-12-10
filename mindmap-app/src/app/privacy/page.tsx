import type { Metadata } from "next";
import Link from "next/link";
import {
  MIN_SERVICE_AGE,
  OPERATOR_NAME,
  TERMS_EFFECTIVE_DATE,
} from "@/lib/terms";

export const metadata: Metadata = {
  title: "プライバシーポリシー — 思索 / Mindmap",
  description: "思索 / Mindmap における個人情報の取り扱い。",
  alternates: { canonical: "/privacy" },
};

/** プライバシーポリシー（REL-03）。運営体制・法令改正時は文言を見直す */
/**
 * 第5条「外国にある第三者への提供」の表（法務レビュー 2026-12-10 への対応）。
 * 事業者・国・措置は公開情報とユーザーの確認（Sentry・Resend は米国、Netlify は
 * データ処理契約を締結、Firebase のデータ処理規約は同意済み）に基づく。
 * 事業者や設定（リージョン）を変えたら、ここを更新して TERMS_VERSION を上げる。
 */
const OVERSEAS_RECIPIENTS = [
  {
    name: "Google LLC（Firebase Authentication、Cloud Functions、Google Analytics、Gmail）",
    country:
      "米国（データベース〈Firestore〉と Cloud Functions の地域は日本〈東京〉）",
    data: "メールアドレス、アカウント ID、利用状況の数値、Google Analytics の Cookie による識別子・IP アドレス・端末とブラウザの情報、運営宛ての通知メール（お問い合わせ・通報の内容と連絡先）",
    measures: "Google のデータ処理規約",
  },
  {
    name: "Groq, Inc.（AI 推論）",
    country:
      "米国（データの保管）。推論は米国・カナダ・サウジアラビア・フィンランド・オーストラリア等の拠点で行われ、リクエストごとの国は当方では特定できません",
    data: "マップのテーマ・ノード内容、年齢帯、AI パーソナリティ設定",
    measures: "Groq Data Processing Addendum（2025年10月15日発効）",
  },
  {
    name: "Netlify, Inc.（ホスティング）",
    country: "米国",
    data: "アクセスログ（IP アドレス等）",
    measures: "Netlify のデータ処理契約",
  },
  {
    name: "Functional Software, Inc.（Sentry。エラー収集）",
    country: "米国",
    data: "エラー情報、利用者 ID",
    measures: "Sentry のデータ処理契約",
  },
  {
    name: "Plus Five Five, Inc.（Resend。メール送信）",
    country: "米国",
    data: "メールアドレス、確認コード、運営への通知文の冒頭",
    measures: "Resend のデータ処理契約",
  },
] as const;

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-page px-5 py-12">
      <article className="mx-auto max-w-2xl">
        <Link
          href="/"
          className="micro-label mb-4 inline-block text-muted hover:text-ink"
        >
          ← ホームへ戻る
        </Link>

        <div className="micro-label mb-2">Privacy</div>
        <h1 className="mb-2 font-display text-[28px] font-bold tracking-tight">
          プライバシーポリシー
        </h1>
        <p className="mb-8 text-xs text-muted">
          最終改定日: {TERMS_EFFECTIVE_DATE}
        </p>

        <div className="space-y-6 text-[14px] leading-[1.9] text-ink">
          <p>
            {OPERATOR_NAME}（以下「当方」）は、「思索 /
            Mindmap」および関連サービス（以下「本サービス」）における個人情報の取り扱いについて、以下のとおりプライバシーポリシー（以下「本ポリシー」）を定めます。
          </p>

          <Section title="1. 収集する情報">
            <p>本サービスは、以下の情報を収集します。</p>
            <ul className="mt-2 list-inside list-disc space-y-1.5 pl-2">
              <li>
                <strong>メールアドレス</strong>:
                アカウント作成・ログイン・お問い合わせ対応のため（Firebase
                Authentication に保存）。
              </li>
              <li>
                <strong>表示名</strong>:
                サービス内の表示のため。未入力時はランダムに生成した名前を使用します。
              </li>
              <li>
                <strong>誕生日</strong>:
                年齢帯を算出し、年齢に応じた AI
                応答の調整および機能制限（15歳未満のコミュニティ投稿制限等）を行うため。
                <strong className="mx-0.5">
                  生の誕生日を AI プロバイダに送信することはありません
                </strong>
                。
              </li>
              <li>
                <strong>プロフィール画像</strong>: Google
                アカウントで連携ログインした場合のみ、Google
                が提供する画像 URL。
              </li>
              <li>
                <strong>マインドマップの内容・コミュニティ投稿</strong>:
                本サービスの提供に必要な範囲で保存します。
              </li>
              <li>
                <strong>通報・お問い合わせの内容</strong>:
                通報の理由と詳細、お問い合わせの内容・メールアドレス、送信者のアカウント
                ID。運営が確認・対応するために保存します（詳細は「6.
                通報とお問い合わせの扱い」）。
              </li>
              <li>
                <strong>アクセスログ等の技術情報</strong>: IP
                アドレス、ブラウザ情報、アクセス日時等。不正利用の防止・統計処理・サービス品質の改善のため。
              </li>
            </ul>
          </Section>

          <Section title="2. 利用目的">
            <ul className="list-inside list-disc space-y-1.5 pl-2">
              <li>本サービスの提供・維持・改善・新機能の開発</li>
              <li>本人確認・認証・不正利用防止</li>
              <li>お問い合わせ・サポート対応</li>
              <li>利用規約への違反への対応・コミュニティの安全確保</li>
              <li>統計処理（個人を特定しない形式）</li>
              <li>法令に基づく対応</li>
            </ul>
          </Section>

          <Section title="3. AI プロバイダへの送信">
            <p>
              マインドマップの提案・解説・レビュー等の生成のため、以下の情報を Groq
              を含む AI プロバイダに送信することがあります。
            </p>
            <ul className="mt-2 list-inside list-disc space-y-1.5 pl-2">
              <li>マインドマップのテーマおよびノード内容</li>
              <li>年齢帯（粗い区分。生の誕生日は送信しません）</li>
              <li>利用者が設定した AI パーソナリティ設定</li>
            </ul>
            <p className="mt-3">
              <strong>氏名・メールアドレスは AI プロバイダに送信しません。</strong>
              ただし、マップの内容はアカウントに結びついた情報として扱い、次条の「外国にある第三者への提供」の対象としています。
            </p>
          </Section>

          <Section title="4. 第三者提供・外部委託">
            <p>
              当方は、法令に基づく場合を除き、利用者の同意なく個人情報を第三者に提供しません。ただし、以下の外部サービスをインフラとして利用し、必要な範囲で情報を委託処理しています。
            </p>
            <ul className="mt-2 list-inside list-disc space-y-1.5 pl-2">
              <li>Google (Firebase Authentication / Firestore / Cloud Functions)</li>
              <li>
                Google Analytics（利用状況の把握。詳細は「10. 利用状況の計測」）
              </li>
              <li>Netlify（ホスティング）</li>
              <li>Groq（AI 推論）</li>
              <li>
                Resend（メール送信。2
                要素認証の確認コードを送るため、送信先のメールアドレスと確認コードを処理します。運営への通知メール（お問い合わせ・通報の冒頭部分）の送信にも使います）
              </li>
              <li>
                Sentry（エラー収集。詳細は「11. エラー情報の収集」）
              </li>
            </ul>
          </Section>

          <Section title="5. 外国にある第三者への提供">
            <p>
              当方は、以下の事業者に個人データの取扱いを委託しており、これらの事業者は日本国外で個人データを取り扱います。当方は、アカウント登録時に本条を確認のうえで同意をいただきます。16
              歳未満の方については、保護者の方の同意をいただきます。
            </p>
            {/* 表だとスマホで列が画面外に隠れるので、事業者ごとに 4 項目を縦に並べる */}
            <ul className="mt-3 space-y-3">
              {OVERSEAS_RECIPIENTS.map((r) => (
                <li
                  key={r.name}
                  className="rounded-[12px] border border-line bg-card p-4"
                >
                  <div className="font-semibold text-ink">{r.name}</div>
                  <dl className="mt-2 grid grid-cols-[6.5em_1fr] gap-x-3 gap-y-1.5 text-[12.5px] leading-[1.7]">
                    <dt className="text-placeholder">国</dt>
                    <dd>{r.country}</dd>
                    <dt className="text-placeholder">提供する情報</dt>
                    <dd>{r.data}</dd>
                    <dt className="text-placeholder">提供先の主な措置</dt>
                    <dd>{r.measures}</dd>
                  </dl>
                </li>
              ))}
            </ul>
            <p className="mt-3">
              米国には、連邦レベルの包括的な個人情報保護法はなく、分野ごとの連邦法や州法によって個人情報が保護されています。また、事業者に政府の情報収集活動への協力を義務付ける制度があります。各国の制度の詳細は、個人情報保護委員会
              <a
                href="https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/"
                target="_blank"
                rel="noopener noreferrer"
                className="mx-1 text-accent-soft underline underline-offset-4 hover:no-underline"
              >
                「外国における個人情報の保護に関する制度等の調査」
              </a>
              をご確認ください。なお、フィンランドは EU
              加盟国であり、個人情報保護委員会が日本と同等の水準にあると認めた国です。
            </p>
            <p className="mt-2">
              提供先の措置は、各事業者と当方との契約（データ処理契約）に基づきます。いずれも、利用目的の範囲内での取扱い、安全管理措置、再委託先の管理を定めています。
            </p>
          </Section>

          <Section title="6. 通報とお問い合わせの扱い">
            <ul className="list-inside list-disc space-y-1.5 pl-2">
              <li>
                <strong>通報</strong>:
                コミュニティの投稿・コメントを通報すると、通報の理由、任意の詳細、通報者のアカウント
                ID、対象の投稿・コメントの ID、日時を保存します。
              </li>
              <li>
                <strong>お問い合わせ</strong>:
                お問い合わせの種類、内容、入力されたメールアドレス、送信者のアカウント
                ID、日時を保存します。
              </li>
              <li>
                これらを閲覧できるのは、運営の管理者のみです（通報は、通報した本人が自分の分の有無を確認することもできます）。
              </li>
              <li>
                新しい通報・お問い合わせに気づけるよう、
                <strong className="mx-0.5">内容の冒頭部分（最大 100 文字）</strong>
                と種類・理由を、運営の管理者のメールアドレスへ通知します。
                送信者のメールアドレスと通報者のアカウント ID は通知に含めません。
              </li>
              <li>
                通報者の情報は、法令に基づく場合を除き、通報の対象となった利用者を含む第三者に開示しません。ただし、法令に基づく開示請求に応じることがあります。
              </li>
              <li>
                お問い合わせの記録は、アカウントを削除するとあわせて削除されます。
              </li>
              <li>
                通報の記録は、不正利用への対応のため、アカウント削除後 1 年間保管したのち削除します。アカウントを削除すると、通報の記録から通報者のアカウント ID を取り除きます。
              </li>
            </ul>
          </Section>

          <Section title="7. データ保持と削除">
            <ul className="list-inside list-disc space-y-1.5 pl-2">
              <li>
                未ログイン（匿名）で作成されたマインドマップは、作成から
                <strong className="mx-0.5">30日</strong>
                を経過した時点で自動的に削除されます。
              </li>
              <li>
                アカウント削除は設定画面から本人がいつでも実行できます。削除するとプロフィール・マインドマップ・投稿・コメント・ブックマークはすべて完全に削除され、復元できません。
              </li>
              <li>
                ただし、通報の記録（第6条に定める期間）、アクセスログ・エラー情報・利用状況の計測データ（第5条の各事業者の保管期間に従います）、および法令により保存が必要な情報（法令の定める期間）は、アカウントの削除後も保管します。
              </li>
              <li>
                削除できない事情がある場合（ログイン不可等）は
                <Link
                  href="/contact"
                  className="mx-1 text-accent-soft underline underline-offset-4 hover:no-underline"
                >
                  お問い合わせフォーム
                </Link>
                から削除請求してください。本人確認のうえ削除いたします。
              </li>
            </ul>
          </Section>

          <Section title="8. 未成年の利用について">
            <ul className="list-inside list-disc space-y-1.5 pl-2">
              <li>本サービスは {MIN_SERVICE_AGE} 歳以上を対象としています。</li>
              <li>
                コミュニティ投稿・コメント機能は、15歳以上の方のみ利用できます。
              </li>
              <li>
                16
                歳未満の方は、アカウント登録時（および規約の改定時）に、保護者の方の同意を得ていることを確認いただきます。
              </li>
              <li>
                未成年の方は、保護者の同意を得たうえで本サービスをご利用ください。保護者の方は、本ポリシーおよび利用規約をご確認のうえ、必要に応じてお子様の利用を監督してください。
              </li>
            </ul>
          </Section>

          <Section title="9. Cookie 等の利用">
            <p>
              本サービスは、認証セッションの維持および利便性向上のため、Cookie
              および類似技術を利用します。また、次項の利用状況の計測にも Cookie
              を用います。ブラウザの設定により Cookie
              を無効化できますが、その場合本サービスの一部機能をご利用いただけないことがあります。
            </p>
          </Section>

          <Section title="10. 利用状況の計測">
            <p>
              本サービスは、機能の改善のために Google Analytics
              を用いて利用状況を計測します。計測するのは「マップを作成した」「AI
              に相談した」「マップを完成した」といった操作の回数と、そのときのノード数・AI
              使用率・設定値（アシストレベル・年齢帯・AI
              の人格）などの数値のみです。
            </p>
            <p className="mt-2">
              <strong>
                マップのテーマ名・ノードの本文・結論など、利用者が書いた内容そのものは計測対象に含めません。
              </strong>
              Google Analytics は Cookie
              を用いて利用者を識別します。計測の際、Google には Cookie による識別子、IP アドレス、端末・ブラウザの情報が送られます。ブラウザの設定や Google
              の提供するオプトアウト機能により、計測を拒否できます。
            </p>
          </Section>

          <Section title="11. エラー情報の収集">
            <p>
              不具合の検知と修正のため、本サービスで発生したエラーの内容（エラーメッセージ、発生箇所、ブラウザの種類、発生時刻、ログイン中の場合は利用者
              ID）を Sentry に送信します。
            </p>
            <p className="mt-2">
              <strong>
                エラー情報にも、マップの本文・メールアドレス・IP
                アドレスは含めません。
              </strong>
              送信前にこれらを取り除いたうえで記録しています。
            </p>
          </Section>

          <Section title="12. 安全管理措置">
            <p>
              当方は、個人情報の漏えい・滅失または毀損の防止その他個人情報の安全管理のために必要かつ適切な措置を講じます。認証情報の管理には
              Firebase Authentication を、データ本体は Firestore
              のセキュリティルールによって最小限のアクセスに絞り込んで保護しています。
            </p>
            <p className="mt-2">
              <strong>外的環境の把握</strong>:
              データベース（Firestore）の保存先は日本（東京）ですが、提供している事業者の
              Google LLC は米国の企業です。当方は、第5条に記載した国（米国など）の個人情報の保護に関する制度を把握したうえで、安全管理のための措置を講じています。また、運営への通知メール（第6条）は、Resend（第5条）から送信し、Google LLC（米国）の Gmail で受け取っています。
            </p>
          </Section>

          <Section title="13. 開示・訂正・削除等の請求">
            <p>
              利用者は、当方が保有する自己の個人情報について、開示・訂正・追加・削除・利用停止を請求できます。
              <Link
                href="/contact"
                className="mx-1 text-accent-soft underline underline-offset-4 hover:no-underline"
              >
                お問い合わせフォーム
              </Link>
              よりご連絡ください。
            </p>
            <p className="mt-2">
              個人情報の開示等の請求があった場合や、当方の氏名・住所についてお問い合わせがあった場合は、遅滞なく運営者の氏名・住所を含めて回答します。
            </p>
          </Section>

          <Section title="14. 本ポリシーの変更">
            <p>
              当方は必要に応じて本ポリシーを変更することがあります。変更後の本ポリシーは、本サイトに掲示された時点から効力を生じます。個人情報の取扱いに関わる実質的な変更については、次回ログイン時に変更後の本ポリシーへの同意をいただきます。
            </p>
          </Section>

          <Section title="15. お問い合わせ窓口">
            <p>
              本ポリシーに関するお問い合わせは、
              <Link
                href="/contact"
                className="mx-1 text-accent-soft underline underline-offset-4 hover:no-underline"
              >
                お問い合わせフォーム
              </Link>
              よりご連絡ください。
            </p>
          </Section>
        </div>

        <div className="mt-10 flex flex-wrap gap-3 text-xs">
          <Link
            href="/terms"
            className="rounded-full border border-line bg-card px-4 py-2 text-muted transition-colors hover:text-ink"
          >
            利用規約 →
          </Link>
          <Link
            href="/contact"
            className="rounded-full border border-line bg-card px-4 py-2 text-muted transition-colors hover:text-ink"
          >
            お問い合わせ →
          </Link>
        </div>
      </article>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 font-display text-[17px] font-bold text-ink">
        {title}
      </h2>
      <div className="text-[13.5px] leading-[1.9] text-muted">{children}</div>
    </section>
  );
}
