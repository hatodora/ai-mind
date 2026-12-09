# 公開準備機能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一般公開前に不足している「コミュニティの通報」「管理者へのメール通知」「SEO/共有カード」「ホームの価値訴求」「プライバシーポリシーの法的記載」を、外部サービスの設定に依存せずコードだけで埋める。

**Architecture:** 既存の Next.js 16 + Firebase 構成に足す。通報は Firestore の新コレクション `reports`（作成のみ可・閲覧は管理者のみ）。管理者通知は `inquiries` / `reports` の作成をトリガーにする Cloud Functions（既存の `sendMail` を再利用）。SEO は Next の metadata ファイル規約（`robots.ts` / `sitemap.ts` / `manifest.ts` / `opengraph-image.tsx`）で実装する。

**Tech Stack:** Next.js 16.5.1（App Router）、React 19、Firestore rules、Cloud Functions v2（Node 22）、Resend、vitest、Playwright。

**Spec:** 本計画の元になった調査は 2026-12-09 の公開準備の検証（会話）。要件の正本は `docs/PRELAUNCH_CHECKLIST.md` と `TASKS.md` の REL-03〜05。

## Global Constraints

- **Next.js は学習データと異なる。** metadata ファイル規約は実装前に `node_modules/next/dist/docs/app/api-reference/file-conventions/metadata/{robots,sitemap,manifest,opengraph-image}.md` を読む（AGENTS.md）。
- **CI と本番ビルドは `functions/node_modules` が無い状態で `tsc` / `next build` が通ること。** `functions/src` を import するテストは `mindmap-app/tsconfig.json` の `exclude` に追加する（`c0a7645` で踏んだ失敗）。
- Firestore rules / Functions を変えたら、**フロントより先に** `cd mindmap-app && firebase deploy --only firestore:rules,functions` する。
- UI 文言は日本語。コミットの末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- 各タスクの終わりに `npm run lint && npx tsc --noEmit && npm test` が通ること。rules を触ったタスクは `npm run test:rules:emulator` も通すこと。
- 外部サービスの設定（Netlify 環境変数、Resend ドメイン認証、予算アラート、App Check 強制）は本計画の対象外。コードはそれらが未設定でも壊れないこと。
- 本番の URL は `https://human-with-ai-mindmap.netlify.app`。独自ドメインに変えたら環境変数 `NEXT_PUBLIC_SITE_URL` だけで切り替わること。

## 着手前にあなたへ確認したいこと（Task 5 のみ関係）

1. **運営者の表示方法。** 現状 `OPERATOR_NAME = "思索 / Mindmap 運営"`（屋号のみ）。個人情報保護法の観点で、(a) 氏名・住所をポリシーに載せる、(b)「請求があれば遅滞なく開示する」と明記する、のどちらにするか。計画は (b) を既定として書いてある。
2. **`TERMS_VERSION` を 2→3 に上げるか。** 上げると全既存ユーザーに再同意画面が出る。計画は、v2 で Sentry/GA を足したときの前例に合わせて「上げる」を既定にしてある。

## Review Focus

公開後に利用者が踏みやすいが、仕様に明記されていない入力・状況。各行のテストは該当タスクに入れてある。

1. 同じ対象を連打・再通報する → 2 回目は作成されず、UI は「通報済み」と表示する（Task 2）。
2. お問い合わせ本文に `<script>` や巨大な文字列が入っている → 通知メールで HTML エスケープされ、冒頭 100 文字で切られる（Task 3）。
3. `ADMIN_NOTIFY_EMAIL` 未設定、または Resend が失敗する → 問い合わせ・通報の保存は成功したまま、トリガーが例外で再試行を繰り返さない（Task 3）。
4. `NEXT_PUBLIC_SITE_URL` が未設定、または末尾に `/` が付いている → sitemap の URL が `//` にならず、既定の本番 URL に落ちる（Task 1）。
5. 共有カード画像に日本語を入れて文字が欠ける → 画像は ASCII のみにする（Task 1）。

---

### Task 1: SEO と共有カード（robots / sitemap / manifest / OGP）

**Files:**
- Create: `mindmap-app/src/lib/site.ts`、`mindmap-app/src/lib/site.test.ts`
- Create: `mindmap-app/src/app/robots.ts`、`sitemap.ts`、`manifest.ts`、`opengraph-image.tsx`
- Create: `mindmap-app/src/app/seo.test.ts`
- Modify: `mindmap-app/src/app/layout.tsx`（`metadata` の拡張）、`mindmap-app/.env.local.example`、`docs/DEPLOY.md`（環境変数表）

**Interfaces:**
- Produces: `SITE_URL: string`（末尾スラッシュなし）、`siteUrl(path: string): string`
- 既定値: `NEXT_PUBLIC_SITE_URL` 未設定なら `https://human-with-ai-mindmap.netlify.app`

- [ ] **Step 1: 失敗するテストを書く（`site.test.ts`）**
  - `siteUrl("/terms")` が `https://human-with-ai-mindmap.netlify.app/terms` になる
  - 環境変数が `https://example.com/`（末尾スラッシュ）でも `siteUrl("/")` が `https://example.com/`、`siteUrl("/terms")` が `https://example.com/terms`（`//` を含まない）
  - `vi.stubEnv` と `vi.resetModules` で env ごとに再 import する
- [ ] **Step 2: 失敗するテストを書く（`seo.test.ts`）**
  - `robots()` の `rules` が `/map/`、`/settings`、`/login`、`/setup`、`/join`、`/api/`、`/community`、`/terms/accept` を disallow し、`sitemap` に `siteUrl("/sitemap.xml")` を返す
  - `sitemap()` が `/`、`/terms`、`/privacy`、`/contact` の 4 URL だけを返す（ログイン必須ページを含まない）
  - `manifest()` の `name` が `思索 / Mindmap`、`display` が `standalone`、`lang` が `ja`
- [ ] **Step 3: 失敗を確認する。** `npx vitest run src/lib/site.test.ts src/app/seo.test.ts` → モジュール未定義で FAIL
- [ ] **Step 4: 実装する。**
  - `site.ts`: `SITE_URL` と `siteUrl(path)`。末尾スラッシュは正規表現で落とす
  - `robots.ts` / `sitemap.ts` / `manifest.ts`: Next 16 のドキュメントどおりの default export（`MetadataRoute.Robots` / `Sitemap` / `Manifest`）
  - `opengraph-image.tsx`: `ImageResponse`（1200×630、Edge 不要）。**文字は ASCII のみ**（`Mindmap` と英語の一文。日本語フォントを同梱しないため。Review Focus 5）。サイズは `export const size` と `contentType` を宣言
  - `layout.tsx`: `metadata` に `metadataBase: new URL(SITE_URL)`、`openGraph`（`type: "website"`、`locale: "ja_JP"`、`siteName`）、`twitter: { card: "summary_large_image" }`、`alternates: { canonical: "/" }` を追加。既存の `title` / `description` は変えない
- [ ] **Step 5: テストが通ることを確認する。** 同じコマンドで PASS
- [ ] **Step 6: ビルドで実物を確認する。**
  - `rm -rf node_modules/.cache` は不要。`functions/node_modules` を一時退避した状態で `npm run build`（CI と同じ条件）
  - `npx next start` を起動し、`curl -s localhost:3000/robots.txt`、`/sitemap.xml`、`/manifest.webmanifest`、`/opengraph-image` が 200、トップ HTML に `og:title` と `twitter:card` があること
- [ ] **Step 7: ドキュメントを更新する。** `.env.local.example` と `DEPLOY.md` の任意環境変数表に `NEXT_PUBLIC_SITE_URL` を追記（独自ドメイン導入時に設定する旨）
- [ ] **Step 8: コミット。** `git add mindmap-app/src mindmap-app/.env.local.example docs/DEPLOY.md && git commit -m "feat(seo): robots/sitemap/manifest/OGP を追加"`

---

### Task 2: コミュニティの通報機能

**Files:**
- Modify: `mindmap-app/firestore.rules`（`match /reports/{id}` を追加）
- Modify: `mindmap-app/firestore-tests/rules.test.ts`（`describe("reports/{id}")` を追加。`inquiries` の describe の直後）
- Create: `mindmap-app/src/lib/report.ts`、`mindmap-app/src/lib/report.test.ts`
- Create: `mindmap-app/src/components/community/ReportDialog.tsx`
- Modify: `mindmap-app/src/app/community/[postId]/page.tsx`（投稿とコメントに「通報」ボタン）
- Modify: `docs/SECURITY_PRODUCTION.md`（通報の運用: 管理者が Firebase コンソールで確認し、投稿を削除する手順）

**Interfaces:**
- Produces（`report.ts`）:
  - `type ReportTarget = { kind: "post"; postId: string } | { kind: "comment"; postId: string; commentId: string }`
  - `const REPORT_REASONS = ["spam", "harassment", "inappropriate", "personal_info", "other"] as const`、`type ReportReason`、`REASON_LABEL: Record<ReportReason, string>`
  - `const REPORT_DETAIL_MAX = 500`
  - `reportDocId(uid: string, t: ReportTarget): string` → `` `${uid}__${t.postId}__${t.kind === "post" ? "post" : t.commentId}` ``
  - `buildReport(uid: string, t: ReportTarget, reason: ReportReason, detail: string, now: number): Report`（`detail` が空なら `detail` キー自体を持たない）
  - `submitReport(report: Report): Promise<"sent" | "duplicate">`（`permission-denied` は `"duplicate"` として扱う）
- ルールのフィールド: `id, targetType('post'|'comment'), postId, commentId(コメント時のみ), reporterUid, reason, detail(任意), status('new'), createdAt`

- [ ] **Step 1: ルールの失敗するテストを書く**（`rules.test.ts`、`verifiedCtx` / `adminCtx` を使用）
  - 検証済みユーザーが `reports/{reportDocId}` を正しい形で作成できる（post / comment 両方）
  - **同じドキュメントへの 2 回目の `set` は失敗する**（Review Focus 1）
  - `reporterUid` が自分でない、`reason` が列挙外、`detail` が 501 文字、`targetType: "comment"` で `commentId` 欠落、`id` が規則と不一致、`status` が `new` 以外 → すべて失敗
  - メール未確認ユーザーは作成できない
  - 一般ユーザーは `get` / `list` / `update` / `delete` すべて失敗、管理者は `get` 成功
- [ ] **Step 2: 失敗を確認する。** `firebase emulators:exec --only firestore,auth --project mindmap-rules-test "npm run test:rules"` → reports 関連が FAIL（既定拒否のため作成テストが失敗）
- [ ] **Step 3: ルールを実装する。** `reports/{id}` に `validReport()`（`hasOnly` で許可キー固定、`d.id == id`、`d.id == request.auth.uid + '__' + d.postId + '__' + (d.targetType == 'post' ? 'post' : d.commentId)`、`reporterUid == request.auth.uid`、`reason in [...]`、`detail` は任意で 500 文字以内、`status == 'new'`、`createdAt is number`）。`allow create: if isVerified() && validReport();`、`allow get, list, update, delete: if isAdmin();`。年齢制限は付けない（閲覧は全年齢なので、通報も全年齢）
- [ ] **Step 4: ルールのテストが通ることを確認する。** Step 2 と同じコマンドで全件 PASS
- [ ] **Step 5: `report.ts` の失敗するテストを書く（`report.test.ts`）。** `reportDocId` の形式、`buildReport` が空 `detail` でキーを持たないこと、`detail` を 500 文字で切ること（切るのは UI 側でなく `buildReport`）
- [ ] **Step 6: `report.ts` を実装する。** `submitReport` は `setDoc(doc(firebaseDb(), "reports", report.id), report)`。`FirebaseError` の `code === "permission-denied"` なら `"duplicate"`、他のエラーは再 throw
- [ ] **Step 7: `ReportDialog.tsx` を実装する。** props は `{ target: ReportTarget; onClose: () => void }`。理由のラジオ（`REASON_LABEL`）、任意の詳細（`REPORT_DETAIL_MAX` のカウンター付き）、送信ボタン。結果は `"sent"` →「通報しました。確認のうえ対応します」、`"duplicate"` →「この内容はすでに通報済みです」を表示（Review Focus 1）。送信中はボタンを無効化して連打を防ぐ。既存のモーダルの見た目（`confirm` ではなく既存の `components/ui` のものがあればそれ）に合わせる
- [ ] **Step 8: 投稿ページに組み込む。** 他人の投稿とコメントに「通報」ボタンを表示（自分の投稿・コメントには出さない）。クリックで `ReportDialog` を開く
- [ ] **Step 9: 全検証。** `npm run lint && npx tsc --noEmit && npm test && npm run test:rules:emulator`
- [ ] **Step 10: ルールを先にデプロイする。** `cd mindmap-app && firebase deploy --only firestore:rules`（フロントの push より前）
- [ ] **Step 11: コミット。** `git commit -m "feat(community): 投稿・コメントの通報機能を追加"`

---

### Task 3: 管理者へのメール通知（お問い合わせ・通報）

**Files:**
- Create: `mindmap-app/functions/src/notify.ts`
- Create: `mindmap-app/firestore-tests/functions-notify.test.ts`
- Modify: `mindmap-app/functions/src/index.ts`（`onInquiryCreated` / `onReportCreated` を追加）
- Modify: `mindmap-app/tsconfig.json`（`exclude` に `firestore-tests/functions-notify.test.ts`）
- Modify: `mindmap-app/functions/.env.example`、`docs/SECURITY_PRODUCTION.md`

**Interfaces:**
- Consumes: `sendMail(msg: MailMessage): Promise<void>` と `MailMessage`（`functions/src/mail.ts`）
- Produces（`notify.ts`）:
  - `inquiryNotifyMail(to: string, inq: { id: string; category: string; message: string }): MailMessage`
  - `reportNotifyMail(to: string, rep: { id: string; targetType: string; postId: string; commentId?: string; reason: string; detail?: string }, siteUrl: string): MailMessage`
  - `notifyInquiry(data: Record<string, unknown> | undefined, send?: (m: MailMessage) => Promise<void>, to?: string | undefined): Promise<void>`（`notifyReport` も同形。`send` の既定は `sendMail`、`to` の既定は `process.env.ADMIN_NOTIFY_EMAIL`）
- 件名の接頭辞は `【思索 / Mindmap 管理】`。本文はカテゴリ・理由・ID と、本文の**冒頭 100 文字だけ**（送信者のメールアドレスは載せない。確認は Firestore コンソールで行う）

- [ ] **Step 1: 失敗するテストを書く（`functions-notify.test.ts`）**
  - `inquiryNotifyMail` の `html` に生の `<script>` が含まれず `&lt;script&gt;` になる（Review Focus 2）。`text` と `html` の本文が 100 文字で切られ、`…` が付く
  - `reportNotifyMail` の本文に `${siteUrl}/community/${postId}` が入る
  - `notifyInquiry`: `to` が `undefined` のとき `send` が呼ばれない／`send` が reject しても `notifyInquiry` は resolve する（Review Focus 3）／`data` が `undefined` でも resolve する
- [ ] **Step 2: 失敗を確認する。** `npx vitest run --config vitest.rules.config.ts firestore-tests/functions-notify.test.ts` → モジュール未定義で FAIL
- [ ] **Step 3: `notify.ts` を実装する。** HTML エスケープは `& < > " '` を置換する小さな関数を同ファイルに置く（本文に入れる文字列すべてを通す）。`notifyInquiry` / `notifyReport` は `to` 未設定なら `logger.warn` して return、`send` の失敗は `reportError`（`observability.ts`）に送って握りつぶす
- [ ] **Step 4: テストが通ることを確認する。** Step 2 と同じコマンドで PASS
- [ ] **Step 5: トリガーを実装する。** `index.ts` に `onDocumentCreated({ document: "inquiries/{id}", region, secrets: [RESEND_API_KEY] }, e => notifyInquiry(e.data?.data()))` と `reports/{id}` の同形。**`region` は Firestore のロケーションと一致させる**: 先に `firebase firestore:databases:get "(default)"` で `locationId` を確認し、`asia-northeast1` でなければその値を使う
- [ ] **Step 6: `tsconfig.json` の `exclude` に新テストを追加し、`functions/node_modules` を退避した状態で `npx tsc --noEmit` と `npm run build` が通ることを確認する。**
- [ ] **Step 7: ドキュメントを更新する。** `functions/.env.example` に `ADMIN_NOTIFY_EMAIL`（通知先。**Resend の試験用差出人 `onboarding@resend.dev` はアカウント所有者宛にしか送れない**ので、独自ドメインの認証前でも、通知先を Resend アカウント所有者のメールにすれば動く旨）。`SECURITY_PRODUCTION.md` に運用手順を追記
- [ ] **Step 8: 全検証とデプロイ。** `npm run lint && npx tsc --noEmit && npm test && npm run test:rules:emulator`、続けて `cd mindmap-app && firebase deploy --only functions`。初回は Eventarc の有効化で失敗することがあるため、エラー文のとおり対処して再実行
- [ ] **Step 9: 実機確認。** あなたが `functions/.env` に `ADMIN_NOTIFY_EMAIL` を入れて再デプロイし、本番でお問い合わせを 1 件送ってメールが届くことを確認する（私は本番の認証情報を持たないため、ここだけ手作業）
- [ ] **Step 10: コミット。** `git commit -m "feat(functions): お問い合わせ・通報の管理者メール通知を追加"`

---

### Task 4: ホームの価値訴求とスマホのフッター重なり

**Files:**
- Modify: `mindmap-app/src/app/page.tsx`（未ログイン時のみ、ヒーロー直下に説明セクションを追加。フッター `<footer className="mt-16 …">` の余白調整）
- Modify: `mindmap-app/e2e/golden-path.spec.ts`

**Interfaces:** なし（表示のみ）。

固定コピー（既存の挙動に即した内容。変えないこと）:
1. 見出し「まず、自分で考える」／本文「ノードを 5 個つくると、AI に相談できるようになります。」
2. 見出し「行き詰まったら、AI と対話」／本文「アイデアの提案、言葉の解説、マップ全体のレビューを、必要なときだけ。」
3. 見出し「ひとりでも、みんなとも」／本文「マップはまずこの端末に保存。ログインするとクラウドに保存でき、コミュニティで共有できます（投稿は 15 歳以上）。」

- [ ] **Step 1: 失敗するテストを書く（`golden-path.spec.ts`）。** 新テスト「未ログインのホームに価値の説明が表示される」: `/` を開き、上の 3 つの見出しが可視であること
- [ ] **Step 2: 失敗を確認する。** `npm run test:e2e -- -g "価値の説明"` → FAIL
- [ ] **Step 3: 実装する。** 既存のデザイントークン（`text-muted`、`border-line`、`bg-card` など）に合わせた 3 カラム（スマホは縦積み）のカード。ログイン済み（`loggedIn`）では表示しない。既存の `anim-float-up` 系の演出を踏襲し、`prefers-reduced-motion` を尊重している既存の仕組みに乗る
- [ ] **Step 4: フッターとマスコットの重なりを直す。** 375px 幅でマスコット（左下固定）がフッターのリンクに被らないよう、フッターの下余白（または左余白）を増やす。ブラウザの `resize_window` で mobile プリセットにして実際に確認する
- [ ] **Step 5: テストが通ることを確認する。** `npm run test:e2e` 全件 PASS、`npm run lint && npx tsc --noEmit`
- [ ] **Step 6: コミット。** `git commit -m "feat(home): 未ログインのホームに価値説明を追加し、フッターの重なりを修正"`

---

### Task 5: プライバシーポリシー・利用規約の追記

**Files:**
- Modify: `mindmap-app/src/app/privacy/page.tsx`、`mindmap-app/src/app/terms/page.tsx`
- Modify: `mindmap-app/src/lib/terms.ts`（`TERMS_VERSION`、`TERMS_EFFECTIVE_DATE`、変更履歴コメント）

**Interfaces:** `TERMS_VERSION` を 3 に（上の「確認したいこと」2 に従う）。`TERMS_EFFECTIVE_DATE` は作業日の日付。

> **法務表現の注意:** 以下は実態を正確に書くための技術者視点の追記で、法的な確認を経たものではない。公開前に専門家のレビューを受けること（`RELEASE_ROADMAP.md` の方針どおり）。

- [ ] **Step 1: 現状を grep で記録する。** `grep -c "外国" privacy/page.tsx`（0 件）、`grep -c "Resend" privacy/page.tsx`（0 件）、`grep -c "通報" privacy/page.tsx terms/page.tsx`（0 件）
- [ ] **Step 2: プライバシーポリシーに追記する。**
  - 「外国にある第三者への提供」節を新設: Google（Firebase / Analytics）、Groq、Netlify、Sentry、Resend のいずれも**米国を含む海外のサーバーで処理される**ことと、その旨に同意のうえ利用してもらう旨
  - 委託先の一覧に **Resend（確認コードのメール送信）** を追加
  - 「通報とお問い合わせの扱い」: 通報の理由・詳細・通報者の ID、お問い合わせの内容とメールアドレスを運営が確認のために保存し、管理者のみが閲覧すること。管理者には内容の冒頭のみがメール通知されること
  - 運営者: 上の確認 1 の回答（既定 (b)）に従い「個人情報の開示等の請求があった場合は、遅滞なく運営者名を含めて回答します」と明記
- [ ] **Step 3: 利用規約に「投稿の取り扱い」を追記する。** 通報を受け、または運営の判断で、不適切な投稿・コメントを予告なく削除できること、繰り返す利用者のアカウントを停止できることを、既存の「3. 禁止事項」の後に 1 節で追加する
- [ ] **Step 4: `terms.ts` を更新する。** `TERMS_VERSION = 3`、`TERMS_EFFECTIVE_DATE` を作業日に、変更履歴コメントに `v3 (YYYY-MM-DD) 海外移転・Resend・通報の扱いを追記。再合意を求める` を追加
- [ ] **Step 5: 検証する。** Step 1 の grep が 1 件以上に変わる。`npm run lint && npx tsc --noEmit && npm test && npm run test:e2e`（フッターから規約・ポリシーに遷移する既存テストが通ること）。`/terms/accept` に誘導される既存ユーザーの動作は `src/lib/terms` の既存テストで担保されていることを確認する
- [ ] **Step 6: コミット。** `git commit -m "docs(legal): 海外移転・Resend・通報の扱いをポリシーと規約に追記（TERMS_VERSION=3）"`

---

## 実行順と依存

Task 1・4・5 は互いに独立。Task 3 は Task 2（`reports` コレクション）に依存するので **2 → 3** の順。Task 5 は Task 2・3 の内容（通報・通知）を記載するため最後に行う。推奨順: **1 → 2 → 3 → 4 → 5**。

## 対象外（次の計画）

- ユーザーのブロック機能、管理者用の画面（REL-05。当面は Firebase コンソールで運用）
- `commentCount` の改ざん対策、公開マップの列挙、CSP、App Check の強制（前回の監査の残件）
- Netlify の環境変数（Sentry DSN など）、Resend の独自ドメイン認証、予算アラート（あなたの作業）

## Self-Review 結果

- **仕様の網羅:** 公開準備の検証で挙げた「コードで直せる」項目（通報、問い合わせ通知、SEO/OGP/robots/sitemap/manifest、ホーム訴求、ポリシー不足、フッター重なり）をすべてタスクに割り当て済み。
- **型の一貫性:** `ReportTarget` / `reportDocId` / `Report` は Task 2 で定義し、Task 3 は `targetType` / `postId` / `commentId` の文字列フィールドだけを使う（`functions` はクライアントの型を import しない）。
- **比率:** 実装本体のコードは載せず、シグネチャ・テストの内容・固定値だけにしてある。
