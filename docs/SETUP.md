# セットアップ手順

最初の1回だけ、15〜20分ほどの作業です。クレジットカードは不要です。

## A. Firebaseを用意する

1. https://console.firebase.google.com/ を開き、Googleアカウントでログイン
2. 「プロジェクトを追加（作成）」→ 名前に `engiryoku` と入力 → 続行。Googleアナリティクスは**オフ**でよい → 作成
3. **匿名ログインを有効にする**
   1. 左メニューの「Authentication」→「始める」
   2. 「ログイン方法（Sign-in method）」タブ →「匿名」→ 有効にする → 保存
4. **Firestoreを作る**
   1. 左メニューの「Databases & Storage」→「Firestore」→「データベースの作成」
   2. エディションを聞かれたら「Standard」
   3. ロケーションは `asia-northeast1`（東京）。あとから変えられません
   4. 「**本番環境モード**」を選んで作成（テストモードは、だれでも読み書きできるので選ばない）
5. **セキュリティルールを貼る**
   1. Firestoreの画面の「ルール」タブを開く
   2. 書いてある文字を全部消し、このリポジトリの `firestore.rules` の中身を全部貼り付ける
   3. 「公開」を押す
6. **接続情報をコピーする**
   1. 左上の歯車 →「プロジェクトの設定」→「全般」のいちばん下「マイアプリ」
   2. `</>`（ウェブ）を押し、名前に `engiryoku` →「アプリを登録」。Firebase Hosting のチェックは不要
   3. 表示された `const firebaseConfig = { ... };` の部分をコピー

## B. GitHubに登録して公開する

1. GitHubの `engiryoku` リポジトリ → 「Settings」→ 左の「Secrets and variables」→「Actions」
2. 「**Variables**」タブ →「New repository variable」
   - Name：`VITE_FIREBASE_CONFIG`
   - Value：Aの6でコピーしたものを、そのまま貼り付け
   - 「Add variable」
3. 左の「Pages」→「Build and deployment」の Source を「**GitHub Actions**」にする
4. 上の「Actions」タブ →「テストして公開する」→「Run workflow」→ 緑の「Run workflow」
5. 数分待って緑のチェックがついたら公開完了：**https://pecpec37-gift.github.io/engiryoku/**

> `firebaseConfig` は公開アプリに必ず入る「宛先」のような情報で、パスワードではありません。データを守っているのはセキュリティルールです。それでもソースコードには書かず、上の Variables で管理します。

## うまくいかないとき

| 症状 | 確かめるところ |
|---|---|
| トップに「ひとりでお試し」しか出ない | Bの2の名前のつづり。登録したあとに、Bの4をもう一度実行 |
| 「つながりません」と出る | Aの3（匿名）が有効か |
| 「許可されていません」と出る | Aの5で「公開」を押したか |
| Actionsが赤い×になる | その画面を開いて、赤い行の文字をClaudeに見せる |

## Firebase Hosting で公開したい場合

GitHub Pages の代わりに使えます。パソコンで `.env.local` を用意し、次を実行します（公開先は `https://プロジェクトID.web.app`）。

```
npx firebase-tools login
npx firebase-tools use --add
npm run deploy:firebase
```
