# デプロイ・障害対応手順書（REL-11）

> **本番は Netlify に一本化**（2026-12-09 決定。それ以前は「本番 Vercel・予備 Netlify」の方針だった）。
> Firebase（Auth / Firestore / Functions）は Netlify から利用する。
> セキュリティ設定の有効化手順は [SECURITY_PRODUCTION.md](SECURITY_PRODUCTION.md) を参照。

**最終更新**: 2026-12-09

---

## 0. 構成

```
GitHub (main)
   └─→ Netlify  … 本番（netlify.toml の base = mindmap-app）
            ↓
   Firebase: Auth / Firestore / Cloud Functions(asia-northeast1)
```

Next.js のアプリ本体はリポジトリ直下ではなく **`mindmap-app/`** にある。
Netlify の `base` でここを起点にしている（`netlify.toml`）。

> **アプリのソースは `mindmap-app/` だけに置く。**
> 以前はリポジトリ直下にも `src/` `functions/` `firebase.json` `firestore.rules` の
> 複製が残っており、直下で `firebase deploy` を打つと古い Functions とルールが
> 本番へ出てしまう状態だった（2026-08-11 に削除）。
> 直下に `firebase.json` を置き直さないこと。Firebase の操作は必ず
> `cd mindmap-app` してから行う。

---

## 1. Netlify（本番）

### 1-1. 初回セットアップ

リポジトリ直下の `netlify.toml` に `base = "mindmap-app"` と
`@netlify/plugin-nextjs` を設定済みなので、GitHub リポジトリを接続すればそのままビルドが通る。

1. Netlify → Add new site → Import from Git で本リポジトリを選ぶ
2. 環境変数を登録（下の「3. 環境変数」）。**値を変えたら再デプロイが要る**
   （`NEXT_PUBLIC_*` はビルド時に埋め込まれるため）
3. Deploy

> 現在の本番: `https://human-with-ai-mindmap.netlify.app`
> （Firebase の承認済みドメインにも登録済み）

### 1-2. カスタムドメイン

1. Netlify → Domain management でドメインを追加
2. **追加したドメインを Firebase の承認済みドメインにも登録する**
   （Firebase コンソール → Authentication → Settings → 承認済みドメイン）
   - **これを忘れると本番でログインだけが失敗する**。最も踏みやすい罠
3. App Check を有効化している場合は、reCAPTCHA 側にもドメインを追加

---

## 2. Vercel（廃止）

2026-12-09 に本番を Netlify へ一本化した。Vercel 側には Firebase 等の環境変数が
入っておらず、アプリはログイン不可の匿名版としてしか動いていなかった。

- Vercel のプロジェクトは **Git 連携を切るか削除する**（push のたびに不要なデプロイが走る・失敗通知が出るのを防ぐ）。
  操作は Vercel ダッシュボード（Settings → Git / Delete Project）で行う
- `mindmap-app/vercel.json` は残してあるが、Vercel を使わないなら削除してよい
- コード中の `VERCEL_ENV` / `VERCEL_GIT_COMMIT_SHA` の参照（`src/lib/observability.ts`）は
  環境名の自動判別用で、Netlify でも動く。残して問題ない

---

## 3. 環境変数

Netlify に登録する（Site configuration → Environment variables）。
テンプレートと各項目の意味は [mindmap-app/.env.local.example](mindmap-app/.env.local.example) を参照。

### 必須

| 変数 | 用途 |
|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` 他 6 個 | Firebase クライアント初期化 |

> AI 経路の切り替え変数は不要になった。ログイン済みなら既定で
> Cloud Functions を使う（`NEXT_PUBLIC_AI_BACKEND=routes` のときだけ旧経路）。

### 任意（設定して初めて有効になる）

| 変数 | 用途 | 未設定時 |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` | App Check（REL-06） | App Check 無効 |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | 利用状況の計測（REL-10） | 計測しない |
| `NEXT_PUBLIC_SENTRY_DSN` | エラー収集（REL-09） | Sentry 無効 |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | ソースマップ送信 | 送信しないだけでビルドは通る |
| `NEXT_PUBLIC_SITE_URL` | sitemap・robots・OGP の絶対 URL。**独自ドメインを導入したときに設定する**（末尾 `/` は不要・付いても無視される） | `https://human-with-ai-mindmap.netlify.app` |

### 本番に入れてはいけないもの

- `NEXT_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN`（App Check の検証を素通りできる）
- `GROQ_API_KEY`（Cloud Functions の Secret Manager 管理。Netlify には置かない）
- `AI_PUBLIC_FALLBACK=on`（未認証で AI を叩けるようになる。判断は SECURITY_PRODUCTION.md 参照）

### Cloud Functions 側

`firebase functions:secrets:set GROQ_API_KEY` と
`mindmap-app/functions/.env`（[テンプレート](mindmap-app/functions/.env.example)）で設定する。

---

## 4. デプロイ前チェックリスト

コードを本番に出す前に上から順に確認する。

- [ ] `npm run lint` が通る
- [ ] `npx tsc --noEmit` が通る
- [ ] `npm test` が通る（単体テスト）
- [ ] `npm run test:e2e` が通る（E2E）
- [ ] CI（GitHub Actions）が緑になっている
- [ ] **Firestore rules を変更した場合**: `npm run test:rules:emulator` が通る
- [ ] **Firestore rules / Functions を変更した場合**: 先に Firebase へデプロイする
      （フロントだけ先に出ると、まだ無い機能を呼びに行って壊れる）
      ```bash
      cd mindmap-app && firebase deploy --only firestore:rules,functions
      ```
- [ ] プライバシーポリシー・利用規約に影響する変更なら
      `src/lib/terms.ts` の `TERMS_VERSION` を上げたか
- [ ] 新しい環境変数を足したなら、Netlify に登録して再デプロイしたか

---

## 5. ロールバック手順

### 5-1. フロントエンド（Netlify）

1. Netlify → Deploys で直前の正常なデプロイを開く
2. **Publish deploy**（そのデプロイを本番に戻す）
3. 数十秒で切り替わる。ビルドし直さないので速い

> 自動公開を止めたいとき（不具合のあるデプロイを固定しない）は **Lock publishing**。

### 5-2. Firestore セキュリティルール

**ルールの巻き戻しはコンソールから行うのが速い**:

1. Firebase コンソール → Firestore → ルール → **履歴**タブ
2. 戻したいバージョンを選び「復元」

コードから戻す場合は、リポジトリを前のコミットに戻して再デプロイ:

```bash
cd mindmap-app && firebase deploy --only firestore:rules
```

> ルールを緩める方向のロールバックは、塞いだ穴を開け直すことになる。
> 復元前に「そのバージョンで何が許可されていたか」を必ず確認すること。

### 5-3. Cloud Functions

Functions にはワンクリックの巻き戻しが無い。
**前のコミットをチェックアウトして再デプロイする**のが確実:

```bash
git checkout <前の正常なコミット> -- mindmap-app/functions
cd mindmap-app && firebase deploy --only functions
```

緊急で止めたいだけなら、機能ごとに環境変数で落とす手もある
（例: `AI_GLOBAL_DAILY_LIMIT=0` にすれば AI 呼び出しが全部止まる）。

### 5-4. 判断の目安

| 症状 | まずやること |
|---|---|
| 画面が真っ白・全ページ 500 | Netlify を直前デプロイに Publish deploy |
| ログインだけ失敗する | Firebase の承認済みドメインを確認（デプロイは巻き戻さない） |
| 特定ユーザーだけ権限エラー | Firestore ルールの履歴を確認 |
| AI だけ動かない | Sentry と Cloud Logging を確認。Groq 障害なら待つ |
| 課金が急増している | `AI_GLOBAL_DAILY_LIMIT` を下げて Functions を再デプロイ |

---

## 6. 定常運用

### 6-1. 月次（毎月1回）

- [ ] `npm audit` を実行し、高危険度の脆弱性に対応
      （`mindmap-app` と `mindmap-app/functions` の両方）
- [ ] Groq の使用量を確認（[console.groq.com](https://console.groq.com/)）
- [ ] Firebase の使用量・課金を確認（Firestore 読み書き、Functions 実行回数）
- [ ] Sentry の未解決エラーを棚卸し
- [ ] Google Analytics で主要指標を確認
      （マップ作成数・AI 利用数・完成率・コミュニティ投稿数）

### 6-2. 気づける状態になっているか

コード側の上限が「止める」役、通知が「気づく」役で、**両方必要**。

| 何が起きたか | どこに出るか |
|---|---|
| 全利用者の AI が停止（日次上限到達） | Sentry（error レベル）＋ Cloud Logging |
| Groq 呼び出しの失敗 | Sentry |
| 画面クラッシュ | Sentry |
| 課金の急増 | GCP 予算アラート（要設定・SECURITY_PRODUCTION.md） |

---

## 7. よくあるつまずき

### 依存を追加した直後、開発サーバーだけ「Cannot find module」で落ちる

Turbopack の `.next/dev` キャッシュが、そのパッケージが無かった頃の
解決結果を持ち越していることがある。**本番ビルドは通るのに dev だけ落ちる**のが特徴。

```bash
cd mindmap-app && rm -rf .next && npm run dev
```

（REL-09 で `@sentry/nextjs` を追加した際に実際に踏んだ。
CI は毎回まっさらなので、この症状はローカル限定）

### 本番でログインだけ失敗する

Firebase の**承認済みドメイン**に本番ドメインが入っていない。
Firebase コンソール → Authentication → Settings → 承認済みドメイン。

### Netlify のビルドが「Next.js が見つからない」で落ちる

リポジトリ直下の `netlify.toml` の `base = "mindmap-app"` が効いていない可能性がある。
Netlify の Site configuration → Build & deploy → Base directory が空欄（または `mindmap-app`）か確認する。

### 環境変数を変えたのに反映されない

`NEXT_PUBLIC_*` はビルド時に JS へ埋め込まれる。Netlify の
Deploys → Trigger deploy → **Clear cache and deploy site** で再ビルドする。

---

## 8. 関連ドキュメント

- [SECURITY_PRODUCTION.md](SECURITY_PRODUCTION.md) — App Check・レートリミット・予算アラート
- [TASKS.md](../TASKS.md) — フェーズごとの進捗
- [RELEASE_ROADMAP.md](RELEASE_ROADMAP.md) — リリース戦略
