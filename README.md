# HPイラスト募集フォーム

- `web/src/` は既存のGoogle Apps Scriptウェブアプリです。Discordアカウント連携、応募受付、添付のDrive保存、受付通知を含みます。画面は `Form.html`、`FormStyles.html`、`FormScript.html` に分け、規約ページは `Privacy.html`、`Terms.html`、`LegalStyles.html` です。
- 公開URLは既存デプロイのままです。フォームは `https://script.google.com/macros/s/AKfycbxbVqe12fvc_UmZUX3T4TfXwdg8-i7rf_Mf4vxmc1ZihNzWPd7mKi_uz2PpdiCVqZgU/exec`、プライバシーポリシーは同じURLの `?view=privacy`、利用規約は `?view=terms` です。Discord Developer Portal の Privacy Policy URL と Terms of Service URL にはこの2つを使います。
- `discord-api/src/` はCloudflare WorkerのDiscord DM中継です。Apps Scriptの署名を検証し、BOTで受理通知を送ります。

## 検証と公開

Node.js 26 で、PRと `main` の変更ごとに型検査、lint、テスト、ビルドを実行します。Apps Scriptは TypeScript を `dist/` へコンパイルしてから `clasp push` します。本番反映はGitHub Actionsの **Deploy production** を `main` から実行し、対象を選択します。対象のデプロイが終わると公開URLを確認します。

| 対象 | GitHub Environment | Secret |
| --- | --- | --- |
| Apps Script | `production-web` | `CLASPRC_JSON` |
| Cloudflare Worker | `production-discord` | `CLOUDFLARE_API_TOKEN` |

Apps Script APIを有効にし、既存デプロイを管理できるGoogleアカウントで `clasp login` します。生成される認証ファイルの内容を `CLASPRC_JSON` に登録します。初回公開前に、Apps Scriptの実行ユーザーが添付保存に使う `drive.file` 権限を承認します。

CloudflareのAPIトークンはArpeggioアカウントのWorkers編集権限に限定します。BOTトークンと署名鍵は既存のWorker SecretsおよびApps Scriptのスクリプトプロパティに置きます。Apps Scriptの既存デプロイIDとWorker名を使うため、公開URLとDiscord OAuthのコールバックURLを維持できます。
