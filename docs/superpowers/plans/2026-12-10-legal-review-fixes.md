# 法務レビュー対応（海外移転・通報・保護者同意・免責）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 法務レビューの指摘（海外移転の情報提供、16 歳未満の保護者同意、通報記録と削除条文の矛盾、免責条項）を、条文とアプリの動作の両方で解消する。

**Architecture:** 保護者同意は登録画面（`/setup`）と再同意画面（`/terms/accept`）に年齢で出し分けるチェックを足し、同意日時を `users/{uid}.guardianConsentAt` に記録する（ルールでも 16 歳未満の v4 同意に必須化）。通報記録は退会時に通報者 ID を外した別 ID の文書へ移し、1 年後に定期実行の関数で消す。条文は `privacy/page.tsx`・`terms/page.tsx` を書き換え、`TERMS_VERSION` を 3→4 に上げて既存ユーザーに再同意を求める。

**Tech Stack:** Next.js 16.5（App Router）、Firebase Auth / Firestore ルール、Cloud Functions v2（`firebase-functions/v2/scheduler` の `onSchedule`）、vitest（単体・ルール・Functions エミュレータ）、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-10-legal-review.md`（法務レビュー）。以下の決定事項はユーザーが 2026-12-10 に確定した:
- 16 歳未満は、登録時・再同意時に「保護者の同意を得ています」チェックを必須にする（自己申告。保護者へのメール承認はしない）
- 通報記録はアカウント削除から 1 年保管。退会時に通報記録から通報者 ID を外す
- 免責の上限は 1 万円
- 事業者情報（会社名・国・措置）は公開情報で案を作り、最終照合はユーザー

## Global Constraints

- `mindmap-app/AGENTS.md`: この Next.js は破壊的変更あり。書く前に `node_modules/next/dist/docs/` の該当ガイドを読む。
- `functions/src` を import するテストは `mindmap-app/tsconfig.json` の `exclude` に足す（CI は `functions/node_modules` なしで tsc・build する）。
- ルールと Functions を先にデプロイし、フロントエンド（`main` への push → Netlify）は後。
- `TERMS_VERSION = 4`、`TERMS_EFFECTIVE_DATE` はリリース日（「2026年12月◯日」形式）。
- 保護者同意の境界は **16 歳未満**（`GUARDIAN_CONSENT_AGE = 16`）。年齢は誕生日から導出したもの（`ageFromBirthDate`）。
- 通報記録の保管期間は **365 日**（`REPORT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000`）。
- 公開する条文に「［要確認］」を残さない（Task 3 のテストで強制）。

## Inputs required from the user (Task 3 の条文確定前に必要)

| # | 項目 | 調べ方 |
|---|---|---|
| U1 | Sentry の保管リージョン（米国 or EU） | Sentry の組織設定、または DSN のホスト（`ingest.us.sentry.io` / `ingest.de.sentry.io`）。組織が未作成なら、作るときにどちらを選ぶか |
| U2 | Resend の送信リージョン | Resend 管理画面。`onboarding@resend.dev` 利用中は既定（米国 us-east-1）の想定 |
| U3 | Netlify の DPA を締結するか | 事前署名済み PDF を記入して privacy@netlify.com へ返送すると締結。しない場合、措置欄は Netlify のプライバシー声明に基づく記述にする |
| U4 | Firebase のデータ処理規約に同意済みか | Firebase コンソール → プロジェクト設定 → 全般 → 「データ処理規約」 |

未回答のまま Task 3 を始めない。回答が来るまで Task 1・2 を進める。

## Review Focus

1. 15 歳で登録し保護者同意済みの人が、あとでプロフィール（表示名など）を保存しても `guardianConsentAt` が消えない（保存は全置換）。→ Task 1 の AuthContext テスト
2. 誕生日の翌日に 16 歳になる人／ちょうど 16 歳の人の境界（16 歳ちょうどは保護者同意不要）。→ Task 1 の `needsGuardianConsent` テスト
3. 退会処理を同じ人で 2 回実行しても（Auth 削除だけ失敗した再実行）、通報記録が二重に作られない・壊れない。→ Task 2 の冪等性テスト
4. 退会した人の通報 ID（`uid__…`）を、元の通報者以外が `get` できるようにならない／仮名化後の文書を一般ユーザーが読めない。→ Task 2 のルールテスト
5. 条文に「［要確認］」や旧来の「利用することにより…同意したものとします」が残ったまま公開される。→ Task 3 の文面テスト

---

### Task 1: 16 歳未満の保護者同意（登録時・再同意時）

**Files:**
- Modify: `mindmap-app/src/lib/terms.ts`（定数・判定関数）
- Modify: `mindmap-app/src/lib/terms.test.ts`
- Modify: `mindmap-app/src/contexts/AuthContext.tsx`（`saveProfile` の入力と全置換時の引き継ぎ、`UserProfile` 型）
- Modify: `mindmap-app/src/types/index.ts`（`UserProfile.guardianConsentAt?: number`）
- Modify: `mindmap-app/src/app/setup/page.tsx`、`mindmap-app/src/app/terms/accept/page.tsx`
- Modify: `mindmap-app/firestore.rules`（`validUser()`）、`mindmap-app/firestore-tests/rules.test.ts`

**Interfaces:**
- Produces: `GUARDIAN_CONSENT_AGE = 16`、`needsGuardianConsent(age: number | null): boolean`（`age !== null && age < 16`）。`saveProfile` の入力に `guardianConsented?: boolean` を追加。

- [ ] **Step 1: 失敗するテストを書く**（`terms.test.ts`）
  - `needsGuardianConsent(15) === true`、`(16) === false`、`(5) === true`、`(null) === false`
- [ ] **Step 2: ルールのテストを書く**（`rules.test.ts` の users）
  - 15 歳で `termsVersion: 4` かつ `guardianConsentAt` なし → `assertFails`
  - 15 歳で `termsVersion: 4` かつ `guardianConsentAt: <number>` → `assertSucceeds`
  - 15 歳で `termsVersion: 3`（旧版合意のまま）かつ `guardianConsentAt` なし → `assertSucceeds`（既存ユーザーの通常保存を壊さない）
  - 16 歳で `termsVersion: 4` かつ `guardianConsentAt` なし → `assertSucceeds`
  - `guardianConsentAt: "x"` → `assertFails`
- [ ] **Step 3: 実行して RED を確認**
  - `cd mindmap-app && npx vitest run src/lib/terms.test.ts` → FAIL（関数未定義）
  - `npm run test:rules:emulator` → 上記の users テストが FAIL
- [ ] **Step 4: 実装**
  - `terms.ts` に定数と関数。
  - `firestore.rules` の `validUser()`: `hasOnly` に `'guardianConsentAt'` を追加。`(!('guardianConsentAt' in d) || d.guardianConsentAt is number)` と、`(d.age >= 16 || !('termsVersion' in d) || d.termsVersion < 4 || 'guardianConsentAt' in d)` を追加（コメントに「保護者同意は自己申告。記録の有無だけを強制」）。
  - `AuthContext.saveProfile`: `input.acceptedTermsVersion !== undefined && input.guardianConsented` のとき `guardianConsentAt = now`。それ以外は `profile?.guardianConsentAt` を引き継ぐ（Review Focus 1）。
  - `/setup` と `/terms/accept`: `needsGuardianConsent(age)` が真のとき、既存の同意チェックの下に 2 つ目のチェックを出し、両方チェックするまで送信不可。文言（そのまま使う）:
    「保護者の方へ：16 歳未満の方のご利用には、保護者の方の同意が必要です。保護者の方が利用規約とプライバシーポリシー（日本国外の事業者への情報の提供〈第5条〉を含む）を確認し、利用に同意しています。」
  - `/setup` の既存チェックの文言に「（日本国外の事業者への情報の提供〈プライバシーポリシー第5条〉を含む）」を足す。`/terms/accept` も同様。
  - 年齢は `/setup` では入力中の誕生日から導出した値、`/terms/accept` では `profile.birthDate`（なければ `profile.age`）から。
- [ ] **Step 5: AuthContext の引き継ぎテスト**（Review Focus 1）。既存の AuthContext / saveProfile のテストがあればそこへ、なければ `src/contexts/saveProfile.test.ts` を作り、`guardianConsentAt: 111` を持つプロフィールで `acceptedTermsVersion` なしに保存しても `guardianConsentAt: 111` が書かれることを assert する（Firestore 境界は `report.test.ts` と同じく `vi.mock("firebase/firestore")` で差し替え）。実装が抽出困難なら、全置換で組み立てる部分を純関数 `buildNextProfile(...)` として `AuthContext.tsx` から切り出してテストする。
- [ ] **Step 6: GREEN を確認**（単体・ルール）。`npm run lint`、`npx tsc --noEmit` も通す。
- [ ] **Step 7: コミット** `feat(consent): 16歳未満は保護者の同意を必須にし、日時を記録する`

### Task 2: 退会時の通報記録の仮名化と 1 年後の自動削除

**Files:**
- Create: `mindmap-app/functions/src/reports.ts`
- Modify: `mindmap-app/functions/src/index.ts`（`deleteAccount` の手順 7 に追加、定期実行の関数を export、冒頭コメントの削除対象一覧を更新）
- Create: `mindmap-app/firestore-tests/functions-reports.test.ts`（エミュレータ。`functions-notify-quota.test.ts` と同じ firebase-admin の取り回し）
- Modify: `mindmap-app/tsconfig.json`（exclude に上記テスト）
- Modify: `mindmap-app/firestore-tests/rules.test.ts`（Review Focus 4）
- Modify: `docs/SECURITY_PRODUCTION.md` §5-3（保管期間と仮名化の運用）

**Interfaces:**
- Produces（`functions/src/reports.ts`）:
  - `REPORT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000`
  - `anonymizeReportsOf(db: Firestore, uid: string, now: number): Promise<number>` — `reporterUid == uid` の通報ごとに、`reporterUid` を除き `reporterDeletedAt: now` と新しい `id` を持つ文書を `reports/deleted__<自動ID>` に作り、元文書を消す（同じバッチで）。戻り値は件数。
  - `purgeExpiredReports(db: Firestore, now: number): Promise<number>` — `reporterDeletedAt < now - REPORT_RETENTION_MS` の通報を削除。戻り値は件数。
- `index.ts`: `export const purgeReports = onSchedule({ schedule: "every day 03:00", timeZone: "Asia/Tokyo", region: REGION }, () => purgeExpiredReports(db, Date.now()).then(() => undefined))`

- [ ] **Step 1: エミュレータテストを書く**（`functions-reports.test.ts`）
  - u1 の通報 2 件・u2 の通報 1 件を用意 → `anonymizeReportsOf(db,"u1",T)` が 2 を返す。`reports` に `u1__` で始まる ID が残らない。新文書は `id` が `deleted__` で始まり、`reporterUid` を持たず、`reporterDeletedAt === T`、`reason`・`postId`・`targetType`・`commentId`（あれば）・`detail`（あれば）・`status`・`createdAt` は元のまま。u2 の通報は無変更。
  - 同じ uid で 2 回実行 → 2 回目は 0 を返し、文書数は変わらない（Review Focus 3）。
  - `purgeExpiredReports`: `reporterDeletedAt = T` の文書は `T + REPORT_RETENTION_MS` では残り、`T + REPORT_RETENTION_MS + 1` で消える。`reporterDeletedAt` のない通報（現役ユーザーのもの）は消えない。
- [ ] **Step 2: ルールのテストを書く**（`rules.test.ts` の reports）
  - `deleted__abc` を seed → 一般ユーザー（u1 含む）の `get` は `assertFails`、管理者の `get` は `assertSucceeds`。
- [ ] **Step 3: RED を確認**
  - `firebase emulators:exec --only firestore,auth --project mindmap-rules-test "npx vitest run --config vitest.rules.config.ts firestore-tests/functions-reports.test.ts"` → FAIL（モジュールなし）
  - ルールのテストは既存ルールで通る見込み（`deleted__` は誰の uid とも一致しない）。通ればそれを確認として記録し、RED は不要。
- [ ] **Step 4: 実装**。`deleteAccount` の手順 7 で `anonymizeReportsOf(db, uid, Date.now())` を呼ぶ（Firestore 側の削除が終わった後、Auth 削除の前）。`purgeReports` を追加。`tsconfig.json` の exclude に新テスト。
- [ ] **Step 5: GREEN を確認**。`npm run test:rules:emulator`（全 rules・functions テスト）、`cd functions && npx tsc --noEmit`。
- [ ] **Step 6: ドキュメント**。`SECURITY_PRODUCTION.md` §5-3 の表に「保管期間：退会から 1 年（毎日 03:00 JST に `purgeReports` が削除）」「退会時に通報者 ID を外した `deleted__…` へ移す」を追記。
- [ ] **Step 7: コミット** `feat(reports): 退会時に通報者IDを外し、1年後に自動削除する`

### Task 3: 条文の改定（TERMS_VERSION 4）

**前提:** U1〜U4 の回答があること。

**Files:**
- Modify: `mindmap-app/src/app/privacy/page.tsx`（第2・3・5・6・7・12条）
- Modify: `mindmap-app/src/app/terms/page.tsx`（第7・8・9条）
- Modify: `mindmap-app/src/lib/terms.ts`（`TERMS_VERSION = 4`、施行日、版履歴コメントに v4 の要約）
- Create: `mindmap-app/src/app/legal-copy.test.ts`（両ページのソースを `fs` で読み、文言を検査する）

- [ ] **Step 1: 失敗するテストを書く**（`legal-copy.test.ts`）
  - 両ページのソースに「要確認」を含まない
  - privacy に「利用することにより」を含まない
  - privacy に「Groq Data Processing Addendum」「Plus Five Five, Inc.」「Functional Software, Inc.」「Netlify, Inc.」「Google LLC」「外国における個人情報の保護に関する制度等の調査」「法令に基づく場合を除き、通報の対象となった利用者を含む第三者に開示しません」「1 年」を含む
  - terms に「1 万円」と「故意または重大な過失がある場合を除き」を含み、「法令上許容される最大限の範囲で責任を負いません」を含まない
  - `TERMS_VERSION === 4`（既存 `terms.test.ts` の版チェックを 4 に更新）
- [ ] **Step 2: RED を確認** `npx vitest run src/app/legal-copy.test.ts src/lib/terms.test.ts`
- [ ] **Step 3: 条文を書く**。文面はスペック §3 の修正条文案を基礎にし、次の決定を反映する:
  - **第2条**: 「利用規約への違反への対応・コミュニティの安全確保」を追加。
  - **第3条**: 「氏名・メールアドレスなど、個人を特定する情報は AI プロバイダに送信しません」→「氏名・メールアドレスは AI プロバイダに送信しません」。
  - **第5条**: スペック §3 の表に差し替え。冒頭は「当方は、アカウント登録時に本条を確認のうえで同意をいただきます。16 歳未満の方については、保護者の方の同意をいただきます。」。行と値:
    - Google LLC（Firebase Authentication・Cloud Functions・Google Analytics）／米国（Firestore の保存先は日本〈東京〉）／メールアドレス、アカウント ID、利用状況の数値／Google のデータ処理規約（U4 が「未同意」ならユーザーに同意を依頼し、文言は変えない）
    - Groq, Inc.／米国（データの保管）。推論はスペック記載の候補国、リクエストごとの国は特定できない旨／テーマ・ノード内容、年齢帯、AI パーソナリティ設定／Groq Data Processing Addendum（2025年10月15日発効）
    - Netlify, Inc.／米国／アクセスログ（IP アドレス等）／U3 が「締結」なら「Netlify のデータ処理契約」、しないなら「Netlify のプライバシー声明に定める安全管理」
    - Functional Software, Inc.（Sentry）／米国（データの保管先は U1）／エラー情報、利用者 ID／Sentry のデータ処理契約
    - Plus Five Five, Inc.（Resend）／米国（送信処理は U2）／メールアドレス、確認コード、通知文の冒頭／Resend のデータ処理契約
    - 表の後に、米国の制度の要点（連邦レベルの包括法がない・政府の情報収集への協力義務）と PPC「外国における個人情報の保護に関する制度等の調査」へのリンク（`https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/`）。U1 が EU のときは「ドイツは EU 加盟国であり、個人情報保護委員会が日本と同等の水準にあると認めた国です」を、フィンランドの記述とあわせて書く。
  - **第6条**: 最後の項を「通報の記録は、不正利用への対応のため、アカウント削除後 1 年間保管したのち削除します。アカウントを削除すると、通報の記録から通報者のアカウント ID を取り除きます。」に置き換え、「通報者の情報は、法令に基づく場合を除き、通報の対象となった利用者を含む第三者に開示しません。」と「法令に基づく開示請求に応じることがあります。」を追加。
  - **第7条**（privacy）と **第7条**（terms）: 「（匿名化しての残存もありません）」を削除し、スペック §3 の但し書き（通報の記録・アクセスログ・エラー情報・利用状況の計測データ・法令により保存が必要な情報は例外）を追記。
  - **第12条**: 「外的環境の把握」として、Firestore の保存先は日本だが事業者の Google LLC は米国企業であること、第5条の国の制度を把握したうえで措置を講じていることを追記。管理者の通知先メールボックス（Gmail）も外部の事業者が管理する旨を 1 文。
  - **terms 第8条**: 「これによって利用者に損害が生じた場合でも、当方は責任を負わないものとします。」を削除し、「これにより利用者に生じた損害については、第9条に定める範囲で責任を負います。」に。
  - **terms 第9条**: 第2項を「当方に故意または重大な過失がある場合を除き、本サービスに関して当方が負う損害賠償の責任は、直接かつ通常の損害に限られ、1 万円を上限とします。」に。
  - **terms 第4条**: 「削除や利用停止を行った場合、可能な範囲で理由をお知らせし、お問い合わせフォームで異議を受け付けます。」を追加。
- [ ] **Step 4: `TERMS_VERSION = 4`、施行日を更新**。
- [ ] **Step 5: GREEN を確認**。単体全件、`npm run lint`、`npx tsc --noEmit`、E2E 全件（`/terms`・`/privacy` が表示できること）。
- [ ] **Step 6: コミット** `docs(legal): 法務レビューを反映（海外移転・通報・免責、TERMS_VERSION=4）`

### Task 4: デプロイ前の全体確認

- [ ] 全体レビュー（最も能力の高いモデルのレビュアー 1 回）→ 指摘の修正。
- [ ] `functions/node_modules` を退避して `npx tsc --noEmit` と `npm run build` が通ること。
- [ ] デプロイ順（ユーザーの承認を得てから）: `firebase deploy --only firestore:rules,functions --project ai-mindmap-app` → `main` にマージして push（Netlify）。
- [ ] 公開後の確認: 未成年の新規登録で 2 つ目のチェックが出ること、既存ユーザーに再同意画面が出ること（16 歳未満は保護者チェック付き）。
