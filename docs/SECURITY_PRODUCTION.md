# 本番セキュリティ有効化 手順書（REL-06）

> コードの実装は完了済み。**すべて既定は「無効」**で、
> このドキュメントの手順どおりに環境変数を設定して初めて有効になる。
> 段階的に入れられるので、上から順に1つずつ進めてよい。

**最終更新**: 2026-07-27

---

## 0. 全体像

| 対策 | 何を守るか | 実装 | 有効化の方法 |
|------|-----------|------|-------------|
| App Check | 正規アプリ以外からの Functions 呼び出し | ✅ 済 | 環境変数2つ |
| 未認証AI経路の遮断 | `/api/ai/*` を使った Groq のタダ乗り | ✅ 済 | **本番は既定で遮断** |
| 日次レートリミット | 1アカウントの使いすぎ | ✅ 済 | 既定で有効 |
| 全体サーキットブレーカー | 課金の暴走（実際に止める） | ✅ 済 | 既定で有効 |
| 予算アラート | 課金の異常に気づく（通知のみ） | ⬜ 手動 | GCP / Groq コンソール |

サーキットブレーカーと予算アラートは役割が違う。
**止めるのはコード側の上限、気づくのがアラート**。両方いる。

---

## 1. Firebase App Check（reCAPTCHA Enterprise）

App Check は「このリクエストは本物の自分のアプリから来たか」を検証する。
有効にすると、curl や自作スクリプトから Cloud Functions を叩けなくなる。

鍵は Google Cloud コンソールの **Fraud Defense** で作る reCAPTCHA Enterprise の鍵を使う。
アプリ側は `ReCaptchaEnterpriseProvider`（`src/lib/app-check.ts`）で読み込む。
v3 の鍵と Enterprise の鍵は種類が違い、混ぜるとトークンが取れない。

### 1-1. 鍵を作る

1. https://console.cloud.google.com/security/recaptcha を開く
2. 画面上部のプロジェクトが `ai-mindmap-app` であることを確認する
3. 求められたら reCAPTCHA Enterprise API を有効にする
4. **鍵を作成** → アプリケーションの種類は **ウェブ**
5. ドメインに本番のドメインを **ホスト名だけ** で入れる（例 `human-with-ai-mindmap.netlify.app`。
   `https://` や末尾の `/` を付けると無効と言われる）
6. 「ドメインの確認を無効にする」はオフのまま、チェックボックスのチャレンジは使わない
7. **`localhost` は入れない**（本番用の鍵に入れてはいけない。ローカルはデバッグトークンを使う）

無料枠を超える規模になったら、Google Cloud の reCAPTCHA の料金を確認すること。
App Check の確認は 1 人あたり 1 時間に 1 回程度しか呼ばれない。

### 1-2. Firebase コンソールに登録

1. Firebase コンソール → **セキュリティ** → **App Check** → **アプリ** タブ
2. 対象の Web アプリを選び、プロバイダに **reCAPTCHA Enterprise** を選ぶ
3. 作った鍵の ID を貼って保存（シークレットキーは無い）

### 1-3. クライアントに鍵を設定

Netlify の環境変数（`mindmap-app/.env.local` も同様）に追加:

```
NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY=<reCAPTCHA Enterprise の鍵の ID>
```

> 鍵の ID はブラウザに露出する前提の公開値なので、これで問題ない。

`NEXT_PUBLIC_` の値はビルド時に埋め込まれるので、Netlify で
**Deploys → Trigger deploy → Clear cache and deploy site** を実行して作り直す。

この時点でクライアントは App Check トークンを送り始めるが、
サーバー側はまだ強制していないので、失敗してもアプリは普通に動く。

### 1-4. しばらく「監視のみ」で様子を見る

Cloud Functions の分は Firebase コンソールの App Check の画面には出ない。
Google Cloud の **ログ エクスプローラ** で次の条件を指定して見る:

```
labels.firebase-log-type="callable-request-verification"
```

ログの `app` が `VALID` なら確認済み、`MISSING` / `INVALID` なら未確認。
**確認済みが 100% 近くになるまで待つ**（数日）。
ここで急に強制すると、まだ古いページを開いている利用者が弾かれる。

### 1-5. 強制を有効化

十分に確認済みの割合が上がったら、`mindmap-app/functions/.env` を:

```
ENFORCE_APP_CHECK=true
```

にして Functions をデプロイ:

```bash
cd mindmap-app && firebase deploy --only functions
```

Cloud Functions（2nd gen の Callable）の強制は、この `enforceAppCheck` の設定だけで効く。
Firebase コンソールに Functions 用の「適用」スイッチは無い。

### ローカル開発でどうするか

App Check を強制した状態でローカル開発すると自分も弾かれる。
その場合は Firebase コンソール → App Check → アプリ → **デバッグトークンを管理** で
トークンを発行し、`.env.local` に:

```
NEXT_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN=<発行されたトークン>
```

**この行は本番の環境変数には絶対に入れないこと**（検証を素通りできてしまう）。

---

## 2. 未認証 AI 経路（`/api/ai/*`）の扱い

### なぜ塞ぐのか

`/api/ai/suggest` などの Next.js API Routes は **認証を要求しない**。
URL さえ分かれば誰でも Groq を呼べる ＝ こちらの API キーで動く無料 AI プロキシになる。
レートリミットはあるが、IP 単位・プロセス内メモリなので、
サーバーレスでインスタンスが分かれると窓も分かれてしまい、実質ほとんど効かない。

### 現在の挙動（コード実装済み）

| `AI_PUBLIC_FALLBACK` | 開発 | 本番 |
|---|---|---|
| 未設定（既定） | 開く | **閉じる** |
| `on` | 開く | 開く |
| `off` | 閉じる | 閉じる |

閉じている間、未ログインの利用者が AI 機能を使おうとすると
「AI機能を使うにはログインが必要です」というエラーになる。

### 判断が必要な点

**未ログインでも AI を使わせたい**という製品方針なら、`AI_PUBLIC_FALLBACK=on` にできる。
ただしその場合は最低限セットで:

- App Check を `/api/ai/*` にも適用する（現状は Functions のみ）
- レートリミットを Redis 等の共有ストアに移す（プロセス内メモリでは効かない）

何もせず `on` にするのは、Groq の請求を他人に開放するのと同じなので避けること。

---

## 3. レートリミットとサーキットブレーカー

### 現在の上限（Cloud Functions 経路 ＝ ログイン利用者）

| 項目 | 既定値 | 環境変数 | 意味 |
|---|---|---|---|
| 1ユーザー / 1時間 | 30回 | （固定） | 連打の抑制 |
| 1ユーザー / 1日 | 120回 | `AI_DAILY_LIMIT` | 1アカウントの使いすぎ防止 |
| **全体 / 1日** | **3000回** | `AI_GLOBAL_DAILY_LIMIT` | **課金の暴走を止める最後の砦** |

日次の区切りは **JST の暦日**。カウンタは以下に保存される:

- ユーザー単位: `users/{uid}/private/usage`
- 全体: `system/aiUsage`

どちらもセキュリティルールでクライアントから完全に遮断済み（Admin SDK のみ）。

### 全体上限に達したらどうなるか

全利用者に対して
「本日のAI利用が全体の上限に達しました。時間をおいてお試しください」
が返る。**サービス全体が AI だけ止まる**状態なので、
上限に達したこと自体を検知できるようにしておくのが望ましい（REL-09 のエラートラッキングと合わせて）。

### 想定利用者が増えたら

`mindmap-app/functions/.env` で引き上げる:

```
AI_GLOBAL_DAILY_LIMIT=10000
AI_DAILY_LIMIT=200
```

### API Routes 経路（開けている場合のみ）

| 項目 | 既定値 | 環境変数 |
|---|---|---|
| 1IP / 1時間 | 30回 | （固定） |
| プロセス全体 / 1時間 | 300回 | `AI_PUBLIC_HOURLY_LIMIT` |

---

## 4. 予算アラート

コード側の上限が「止める」役割、こちらは「気づく」役割。

### 4-1. Google Cloud（Firebase）

1. https://console.cloud.google.com/billing → 対象の請求先アカウント
2. **予算とアラート** → **予算を作成**
3. 対象プロジェクト: この Firebase プロジェクト
4. 予算額: 月額の上限（例 3,000円）
5. しきい値: **50% / 90% / 100%** で通知
6. 通知先メールを設定

> Firebase の無料枠（Spark）を超えると Blaze（従量課金）が必要。
> Cloud Functions を使っている時点で Blaze のはずなので、予算アラートは必須。

### 4-2. Groq

1. https://console.groq.com/ → **Settings** → **Billing / Limits**
2. 使用量の上限・アラートを設定（プランにより項目名が異なる）
3. **API キーの利用状況を月次で確認する**（REL-11 の月次レビューに含める）

> Groq 側にハードな支出上限がない場合、`AI_GLOBAL_DAILY_LIMIT` が
> 実質の防波堤になる。想定コストから逆算して値を決めること。

---

## 5. 環境変数まとめ

### `mindmap-app/.env.local` / Vercel

```bash
# Firebase（既存）
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

# AI のバックエンド。未設定＝ログイン済みは自動で Functions 経由。
# Functions 未デプロイの検証環境でのみ routes を指定する
# NEXT_PUBLIC_AI_BACKEND=routes

# App Check（REL-06）
NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY=<reCAPTCHA Enterprise の鍵の ID>
# ↓ ローカル専用。本番には入れない
# NEXT_PUBLIC_FIREBASE_APPCHECK_DEBUG_TOKEN=<デバッグトークン>

# 未認証 AI 経路（REL-06）。未設定なら本番は自動で閉じる
# AI_PUBLIC_FALLBACK=off
# AI_PUBLIC_HOURLY_LIMIT=300
```

### `mindmap-app/functions/.env`

```bash
# App Check の強制（1-4 の監視で問題ないと確認してから true に）
ENFORCE_APP_CHECK=false

# レートリミット（REL-06）
AI_DAILY_LIMIT=120
AI_GLOBAL_DAILY_LIMIT=3000

# 2要素認証のメール送信（MFA-02）
# resend にしないと、6桁コードは «Functions のログに出るだけ» になる
MAIL_PROVIDER=resend
MAIL_FROM=思索 / Mindmap <noreply@あなたのドメイン>

# 管理者への通知（お問い合わせ・通報）。未設定なら通知しないだけで、保存は成功する
ADMIN_NOTIFY_EMAIL=あなたのメールアドレス
# 通報メールのリンクの基準（未設定なら Netlify の本番 URL）
# SITE_URL=https://example.com
```

> `GROQ_API_KEY` と `RESEND_API_KEY` は `.env` ではなく
> **Secret Manager**（`defineSecret`）で管理する。
> 設定は `firebase functions:secrets:set GROQ_API_KEY` /
> `firebase functions:secrets:set RESEND_API_KEY`。

---

## 5-2. 2要素認証のメール送信（MFA）

### なぜ自前で作っているか

Firebase Authentication の多要素認証は Identity Platform（有料）が要るうえ、
SMS と TOTP しか無く、**メールの6桁コードは提供されていない**。
そのためアプリ側で実装している。

画面を隠すだけでは意味がない（IDトークンさえあれば Firestore を直接叩ける）ので、
実際の境界は**カスタムクレームとセキュリティルール**で作ってある。

| クレーム | 意味 |
|---|---|
| `mfaRequired` | この利用者は2要素認証を有効にしている |
| `mfa` | 最後に6桁コードを通した時刻（ミリ秒） |

ルールは `request.auth.token` のこの2つだけを見る（追加の読み取りが要らない）。
どちらも Admin SDK でしか付けられないので、クライアントから偽装できない。

#### 検証は «そのサインインの後» のものだけ有効

`mfa` はユーザー単位のクレームで、サインインのたびには消えない。
これだけを見ていると、本人が30日以内にコードを通していれば、
**パスワードを盗んだ別人が新しくサインインしてもコード無しで入れてしまう**。

そこでトークンの標準クレーム `auth_time`（そのサインインの時刻・秒）を使い、
`mfa >= auth_time * 1000` のときだけ «通っている» とみなす。
別の端末・別のブラウザでサインインし直せば、必ずコードを求められる。
同じ端末でサインインしたままなら（トークンを更新しても `auth_time` は変わらない）30日は聞かれない。

- `firestore.rules` の `mfaAfterSignIn()`、`src/lib/two-factor.ts` の `hasFreshVerification()`、
  `functions/src/two-factor.ts` の `mfaSessionOk()` が同じ判定を持つ。**変えるときは3つとも直す**
- `auth_time` が数値で無いトークンは束縛しない（従来の30日判定に戻る）。
  前提が外れても有効にしている人を締め出さないための安全弁
- Callable Functions は Firestore ルールを通らないので、`requireVerifiedUser` が同じ判定を行う。
  AI・招待の発行/受諾/取り消し・退会（`deleteAccount`）はコードを通していないと拒否される

### Resend の設定

1. <https://resend.com> でアカウントを作る（無料枠 3,000通/月・100通/日）
2. API キーを発行する
3. `firebase functions:secrets:set RESEND_API_KEY` で登録する
4. `functions/.env` に `MAIL_PROVIDER=resend` を書く
5. 独自ドメインを使う場合は Resend でドメインを認証し、`MAIL_FROM` を設定する

> **ドメイン認証をしないうちは、自分のアカウントのアドレス宛にしか送れない。**
> 試すだけなら `MAIL_FROM` を省略して `onboarding@resend.dev` のままでよい。
> 一般公開する前には必ずドメイン認証を済ませること。

### 設定しないとどうなるか

`MAIL_PROVIDER` が `resend` でなければ、**本番ではメールの送信が失敗する**
（コードと宛先がログに残らないようにするため。`console` が使えるのは
Functions のエミュレータ上だけ）。
利用者はコードを受け取れないので **2要素認証を有効にした人がログインできなくなる**。
公開前に必ず送信経路を通しておくこと。

### 上限

| 項目 | 値 |
|---|---|
| コードの有効期限 | 10分 |
| 間違えられる回数 | 5回（超えたら再送が必要） |
| 再送の間隔 | 60秒 |
| 発行できる回数 | 1時間に5回 |
| 再検証を求める間隔 | 30日（ただしサインインし直すたびに必要） |
| 有効／無効の切り替えに求める直近の検証 | 10分以内 |

コードは平文で保存していない（scrypt でハッシュ化）。
置き場の `twoFactorChallenges/{uid}` はクライアントから読み書き一切不可。

> **間違えた回数の数え方に注意**: Firestore のトランザクションは、
> コールバックが例外を投げるとロールバックされ、中の書き込みは捨てられる。
> 失敗の理由は値として返し、コミットが済んでから投げること
> （`handleVerifyTwoFactor` はそうしている。`firestore-tests/two-factor-functions.test.ts` が守っている）。

---

## 5-3. 通報の運用

コミュニティの投稿・コメントには「通報」ボタンがある（他人のものにだけ出る）。
通報は Firestore の `reports/{通報者UID}__{postId}__{post|commentId}` に保存される。

| 項目 | 内容 |
|---|---|
| 作成できる人 | メール確認済みのログインユーザー（年齢制限なし） |
| 読める人 | 一覧・閲覧は管理者のみ（カスタムクレーム `admin: true`）。通報者は **自分の通報の有無だけ** 確認できる（再通報かどうかをアプリが判定するため。一覧はできない） |
| 同じ対象への再通報 | ドキュメント ID が同じになるのでルールが拒否する。拒否されたとき、自分の通報が実際にあれば画面は「通報済み」、無ければ「通報できませんでした」（ルール未反映などを「通報済み」と誤表示しない） |
| 通報者が退会したとき | 通報は消さず、通報者 ID を外した `reports/deleted__<自動ID>` へ移す（元の `uid__…` は削除。`reporterDeletedAt` に退会日時）。管理者だけが読める |
| 保管期間 | 退会から **1 年**。毎日 03:00（日本時間）に Functions の `purgeReports` が期限切れを削除する。現役の利用者の通報は自動では消さない |
| 保存される内容 | 理由（5 種）、任意の詳細（500 文字まで）、通報者の UID、日時、`status: "new"` |

### 確認と対応の手順（管理画面はまだ無い。Firebase コンソールで行う）

1. Firebase コンソール → Firestore → `reports` を開き、`status` が `new` のものを日時の新しい順に見る
2. `targetType` と `postId`（コメントなら `commentId` も）で対象を開く
   - 投稿: `posts/{postId}`、コメント: `posts/{postId}/comments/{commentId}`
3. 規約に反するなら対象のドキュメントを削除する
   - **投稿を消しても `posts/{postId}/comments` のコメントは残る**。コンソールではサブコレクションを個別に消す
   - ブックマークした人の `users/{uid}/bookmarks/{postId}` には投稿のタイトル等が写しとして残る（一覧から開くと「見つかりません」になる）。通報内容が個人情報の場合は、必要に応じて該当の写しも消す
4. 対応したら、その通報ドキュメントの `status` を `resolved` に書き換える（記録用。ルール上、更新できるのは管理者だけ）

### メール通知（お問い合わせ・通報）

管理画面が無いので、届いたことに気づけるよう、**お問い合わせと通報が作られるたびに**
`ADMIN_NOTIFY_EMAIL` へメールが飛ぶ（Cloud Functions の `onInquiryCreated` / `onReportCreated`）。

| 項目 | 内容 |
|---|---|
| 本文に載るもの | カテゴリ／理由、（お問い合わせは）ID、（通報は）投稿ページへのリンクとコメント ID、本文の **冒頭 100 文字だけ** |
| 載せないもの | 送信者のメールアドレス、通報者の UID（通報のドキュメント ID にも UID が入るので、通報 ID も載せない）。全文は Firestore コンソールで確認する |
| 未設定のとき | `ADMIN_NOTIFY_EMAIL` が無ければ警告ログだけで何も送らない。問い合わせ・通報の保存には影響しない |
| 1 日の上限 | **30 通／日（UTC）**。`ADMIN_NOTIFY_DAILY_LIMIT` で変更。通知は 2 要素認証の確認コードと **同じ Resend アカウント** を使うので、問い合わせ・通報を大量に作られても確認コードの送信枠を食い尽くされないための歯止め。上限に達すると、その日は通知が止まり、Functions のログに「通知メールの 1 日の上限に達したため送りません」が残る（内容は Firestore に保存されているので、コンソールで確認する） |
| 送信に失敗したとき | エラーを記録する（Sentry を設定していればそこにも出る）だけで、再試行はしない |
| 重複 | Firestore トリガーは「少なくとも 1 回」配信なので、まれに同じ通知が 2 通届くことがある |

**独自ドメインの認証前でも動かせる。** 差出人が Resend の試験用 `onboarding@resend.dev` のあいだは、
Resend は **アカウント所有者のメールアドレス宛にしか送れない**。そこで `ADMIN_NOTIFY_EMAIL` を
Resend アカウントに登録したメールにすれば、ドメイン認証を待たずに通知を使える。

前提: `MAIL_PROVIDER=resend` と Secret `RESEND_API_KEY`（2要素認証と同じもの。5-2 参照）。
`MAIL_PROVIDER` が `resend` でないと、本番では送信が失敗してエラーログが残るだけになる。

---

## 6. 有効化チェックリスト

公開前に上から順に潰していく。

- [ ] Firestore ルールをデプロイ（`firebase deploy --only firestore:rules`）
- [ ] Cloud Functions をデプロイ（`deleteAccount`・新レートリミット・2要素認証を含む）
- [ ] **2要素認証**: Resend の API キーを Secret に登録（`firebase functions:secrets:set RESEND_API_KEY`）
- [ ] **2要素認証**: `functions/.env` に `MAIL_PROVIDER=resend` を設定して再デプロイ
- [ ] **2要素認証**: 独自ドメインを Resend で認証し `MAIL_FROM` を設定
- [ ] **2要素認証**: 自分のアカウントで有効化 → ログアウト → 再ログインで6桁を要求されることを実測
- [ ] **2要素認証**: 有効化して通した直後に別のブラウザでサインインし、**再びコードを求められる**ことを実測（`auth_time` がルールで使えている確認。求められずに入れるなら `mfaAfterSignIn()` が効いていない）
- [ ] **2要素認証**: 同じブラウザのままリロード・トークン更新をしてもコードを聞き直されないことを実測
- [ ] **管理者通知**: `functions/.env` に `ADMIN_NOTIFY_EMAIL`（Resend アカウント所有者のメール）を設定して再デプロイ → 本番でお問い合わせを 1 件送り、メールが届くことを実測
- [ ] **通報**: 自分以外のアカウントで投稿を通報 → `reports` にドキュメントができ、もう一度通報すると「通報済み」と出ることを実測
- [ ] 本番に `NEXT_PUBLIC_AI_BACKEND` を **設定していない**ことを確認（既定で Functions 経由）
- [ ] 未認証 AI 経路が本番で閉じていることを確認（`/api/ai/suggest` に POST して 403）
- [ ] reCAPTCHA Enterprise の鍵を Fraud Defense で作り、Firebase App Check に登録
- [ ] `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` を本番に設定
- [ ] App Check の検証済み比率を数日観察（100% 近くになるまで待つ）
- [ ] `ENFORCE_APP_CHECK=true` にして Functions を再デプロイ ＋ コンソールで「適用」
- [ ] GCP の予算アラートを設定（50/90/100%）
- [ ] Groq の使用量アラート・上限を設定
- [ ] `AI_GLOBAL_DAILY_LIMIT` を想定コストから逆算して調整
- [ ] レートリミットの動作を本番で1回実測（上限まで叩いて 429/resource-exhausted を確認）

---

## 7. 関連

- [TASKS.md](../TASKS.md) — REL-06 の進捗
- [RELEASE_ROADMAP.md](RELEASE_ROADMAP.md) — リリース戦略
- [mindmap-app/firestore.rules](mindmap-app/firestore.rules) — アクセス制御の本体
- REL-09（エラートラッキング）— 全体上限到達の検知はこちらと合わせて
