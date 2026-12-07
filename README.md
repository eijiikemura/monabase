**日本語** | [English](README.en.md)

<p align="center"><img src="src/assets/icon.png" width="96" alt="MonaBaseのロゴ" /></p>

# MonaBase

**Oracle Database**・**PostgreSQL**・**MySQL**に対応した、**AIネイティブなデスクトップ型データベースIDE**です。Electron、React、TypeScriptで開発しています。

ストアドプログラムの作成・修正、トレースに基づくデバッグ、SQL作成、SQLチューニング、テストデータ生成、回帰テストのケース作成をAIで支援します。**ストアドプログラムのソースとカスタムER図をGitで管理**し、変更内容を確認してから反映できます。さらに、メイン画面の**Commit／Rollbackによるトランザクション制御**と**読み取り専用接続モード**で、DBへの変更を意識した作業を支援します。

**公式サイト：** [MonaBase](https://eijiikemura.github.io/monabase/ja/) · **マニュアル：** [日本語](https://eijiikemura.github.io/monabase/ja/guides/getting-started/) / [English](https://eijiikemura.github.io/monabase/guides/getting-started/) · **ダウンロード：** [GitHub Releases](https://github.com/eijiikemura/monabase/releases)（公開済みリリースの有無をご確認ください）

## 機能をGIFで見る

![日本語UIでSQL、Git差分、AI支援、トレース解析、ER図、データ作成、回帰テストを紹介](docs/screenshots/monabase-overview.ja.gif)

約20秒・無音・ループ再生。架空データを使った実際の日本語UIを切り替え、画面の要点を拡大した紹介GIFです。連続した実操作の録画ではありません。[英語UIの紹介はこちら](README.en.md#feature-tour)。

## 主な機能

- **6つのAIアシスタント。** ソース編集、トレース解析、SQL作成、チューニング、データ生成、回帰テストの各画面から、その作業に必要なコンテキストを用意してAIを利用できます。OpenAI互換のプロバイダーとモデルを選択できます。
- **実行記録とAIを組み合わせたトレース解析。** プログラムの実行を記録し、ソース行や変数値を確認できます。AIは実行記録に基づく擬似ステップ実行を組み立てます。記録済みトレースの解析には、Oracleのライブな`DBMS_DEBUG`セッションを維持する必要がありません。
- **ソースとER図のGitバージョン管理。** ストアド定義やカスタムER図の変更履歴を記録し、差分比較や過去の設計確認、履歴からの復旧SQLの参照ができます。
- **トランザクション制御と本番環境を意識した安全機能。** 対応する画面でDMLを実行し、未確定のトランザクション状態を確認して、メイン画面から明示的にCommitまたはRollbackできます。読み取り専用接続、接続先を識別する色、操作前のレビューも誤操作のリスクを下げます。
- データベースオブジェクトの参照・管理、SQLの作成・実行、実行計画の確認、結果編集、データのインポート／エクスポートに対応します。
- 日本語と英語の表示、テーマや日付形式のカスタマイズに対応します。
- **データ検証。** 取得結果のコピーをマスキングして保存し、SQL結果を重複件数・キー指定で比較できます。ストアドの引数と期待値・確認SELECTを保存し、回帰テストとして再実行できます。AIによるケース追加の提案と、AI未設定時の依頼ファイル出力・回答JSON読込にも対応し、内容の確認後に明示実行します。[使い方と制約](docs/DATA_VALIDATION.md)。

- **ベクトル検索。** Oracle／PostgreSQLのネイティブベクトル列を検索し、ローカルでの文章のベクトル化、チャンク管理、HNSW索引、完全検索と近似検索の比較、再開可能なバッチ、認証付き検索APIを利用できます。[設定と制約](docs/VECTOR_SEARCH.md)。

## データベース開発の各工程を支援するAI

MonaBaseのAIは、汎用的なコード補完パネルだけではなく、作業中の画面に組み込まれています。

| AIアシスタント | 主な用途 |
| --- | --- |
| ストアド・トリガーの実装 | 対象のオブジェクト定義をコンテキストにして、プロシージャ、ファンクション、ビュー、トリガー（Oracleはパッケージ本体も）の作成・修正を依頼し、提案されたソース差分を確認します。 |
| トレースに基づくデバッグ | 記録された実行順序、行、分岐、変数値を追い、想定と実際の動作が異なる箇所を調べます。 |
| SQL作成 | SQLウィンドウやクエリビルダーで、関連するテーブルやビューをコンテキストにして、必要なクエリを自然言語で指示します。 |
| SQLチューニング | 実行計画や関連定義を使ってSQLを検討し、改善案を実際の実行計画と結果で検証します。 |
| テストデータ生成 | 必要なサンプルデータを指示し、生成ルールとプレビューを確認してから、明示的にデータを登録します。 |
| 回帰テストのケース作成 | 確認済みの実行と業務ルールから引数・期待値・確認SQLの追加案を作成。AI未設定時は依頼ファイルと回答JSONで外部チャットと連携し、確認してから明示的に実行します。 |

**AIがデータベースに直接接続したり、SQL実行ツールを与えられたりすることはありません。** MonaBaseは選択されたコンテキストを設定済みのAIサービスへ送信します。ソースの適用、SQLの実行、データ登録は、利用者が確認して開始する操作です。送信前のプレビューと提案差分を確認できます。対応するプログラムオブジェクトでは、Gitコミット画面で**保存済みの「採用されたAI変更要約」**を編集可能なコミットメッセージとして再利用できます。この操作自体は**新たなAIリクエストを送信しません**。ただし、AI支援を依頼する際には、選択したソースやトレースの値がAI事業者へ送信されます。

**OpenAI互換のChat Completionsエンドポイント**とモデルを設定できます。互換性のあるクラウドサービスやローカルAIプロバイダーを選べますが、利用できる機能やコンテキスト長はサービス・モデルによって異なります。AI機能は任意です。

## ライブデバッグではなく、記録した実行を解析

MonaBaseは、対応するプログラムにトレース処理を組み込み、その実行を後から調べられる形で記録します。数千行規模のPL/SQLプログラムなど、ライブな`DBMS_DEBUG`によるデバッグが煩雑になったり不安定になったりする場面でも、取得済みトレースの解析ならデバッグ対象とデバッグ側の2セッション間で同期を維持する必要がありません。[OracleのDBMS_DEBUG公式ドキュメント](https://docs.oracle.com/en/database/oracle/oracle-database/19/arpls/DBMS_DEBUG.html)には、このライブデバッグの仕組みが説明されています。

同じ実行記録をAIの解析材料にもできます。トレースをデバッグアシスタントへ渡し、**擬似的なステップ実行**を組み立ててもらい、繰り返し実行された行やループ、記録された変数値を調べて、仮説を実行結果と照合できます。AIはソースだけでなく実行記録を根拠に推論しますが、DB上で自律的にステップ実行やSQL実行をするわけではありません。

トレース解析は**記録の再生**であり、接続したまま操作するライブデバッガではありません。対応構文、トレース量、実行時間などによる制約もあります。また、トレース記録のために計測対象プログラムを実際に動かすと、データ変更などの副作用が生じ得ます。記録時は適切なテストデータを利用してください。

## DB設計もGitでバージョン管理

**カスタムER図も、ストアドソースと同様にGitで管理できる設計資料**です。レイアウトや図上のリレーションを保存し、設計変更の履歴を残して、最終的な画像だけでなく過去の設計も確認できます。ER図上のリレーションを編集しても、データベースの外部キー制約は自動変更されません。

オブジェクトのGitタブにある**スキーマ変更レビュー**では、DBの定義とGitに記録されたソース、ローカルファイルを比較できます。一覧を再取得して差分を確認し、複数のカテゴリから関連オブジェクトを選択して1つのコミットにまとめられます。**2つの版を比較**では保存済みの任意の2バージョンを比較します。Pullで競合した場合はファイルごとに内容を確認し、テキストを解決するか片側を採用して、マージの完了または中止を選択できます。これらのGit操作によってDBへSQLが自動適用されることはありません。

## 本番環境での慎重な作業を支援

参照作業には**読み取り専用接続モード**を利用できます。MonaBaseは実行可能なSQLをチェックし、DBの読み取り専用トランザクションを利用して、更新処理、ストアド実行、トレース実行をこのモードで制限します。書き込み可能なメイン接続では、対応するSQL画面やデータ編集画面で実行したDMLを未確定のまま保持し、メイン画面上部の**Commit**または**Rollback**で確定・取り消しできます。これらは該当する接続とトランザクションの範囲で動作し、独立した任意のDBセッションまで一括制御するものではありません。接続先を示す色や操作レビューも、対象と内容の確認に役立ちます。詳しくは[トランザクション制御ガイド](https://eijiikemura.github.io/monabase/ja/guides/transaction-control/)をご覧ください。

これらの保護機能は、DBアカウントの最小権限設定や本番環境の変更管理手順を補完するものです。Oracle・PostgreSQL・MySQLでは対応操作が異なり、DDLによってそれ以前の変更が暗黙的にコミットされる場合もあります。**Rollbackですべての変更を取り消せるわけではありません。**

## MySQL 8.4 / 9.x対応

MySQLでも、SQL・表編集・テストデータ生成・クエリビルダー・クロス集計・ER図、ストアド／トリガーの開発・トレース解析、Git・AI支援、DBA画面を利用できます。MariaDBは対象外です。

| 機能 | MySQLの動作・違い |
| --- | --- |
| 接続・取引 | 直接／SSH接続、証明書検証付きTLS、読み取り専用に対応。編集・生成はInnoDBが対象で、DMLは主画面のCommit／Rollbackで確定・取消します。DDLは失敗時も先行変更を暗黙に確定する場合があります。 |
| SQL・チューニング | 型付きバインド・履歴・書式設定・日付表示、推定JSON実行計画、AI依頼と外部AI向け依頼ファイルに対応。既定は接続DBで、他DBは修飾名を使います。 |
| 開発・Git | 表・ビュー・プロシージャ・関数・トリガーのDB定義とカスタムER図を履歴管理。AIの提案は下書きで、DB変更は明示確認後です。ストアドの置換はDROP＋CREATEを伴い、失敗時の復元は明示操作です。DELIMITER付き定義の確認付き取り込みも使えます。 |
| トレース・AIデバッグ | プロシージャ・関数・トリガーを隔離コピーで記録。明示したテスト行だけを使い、元の行・他トリガー・外部キーは含めません。カーソル・入れ子・ハンドラー等を記録しますが、結合・副問い合わせ・他ルーチン呼出し・動的SQL・COMMIT・SELECT結果セット等は未対応です。 |
| 生成・管理 | AUTO_INCREMENT／生成列はDB管理として生成から除外。ユーザー／権限／セッション／ロック、DB作成・既定値変更に対応。ストレージ情報は参照中心で、独立シーケンス・パッケージ・マテリアライズドビュー等の固有機能は再現しません。 |

接続画面では「MySQL」を選ぶだけで8.4／9系を自動判別します。専用環境で8.4.13と9.7.4を検証しています。MySQL 9の実行計画形式はアプリの接続内で互換設定を行い、サーバー全体は変更しません。

詳しくは[オンラインガイド](https://eijiikemura.github.io/monabase/ja/guides/getting-started/)と[MySQLの詳細仕様（英語）](docs/MYSQL.md)をご覧ください。古い配布ファイルはMySQLに未対応の場合があるため、ダウンロードする版のリリース説明をご確認ください。

## スクリーンショット

Gitによるストアドプログラムの履歴と左右のソース差分：

![OracleのストアドファンクションのGit履歴（3版）とソース差分](docs/screenshots/git-source-history-ja.png)

対象DBのコンテキストを使ったAIコーディングと、応答・変更提案の確認：

![日本語UIのAIアシスタントとストアドのソース](docs/screenshots/manual/ja/ai-coding-assistant.png)

OracleのSQL編集画面と受注データの検索結果：

![架空の受注サマリーを表示したOracleのSQLワークスペース](docs/screenshots/manual/ja/sql-workspace.png)

PostgreSQLのカスタムER図（保存した図はGitで履歴管理可能）：

![顧客・注文・注文明細・商品を表示するPostgreSQLのER図](docs/screenshots/er-diagram-ja.png)

AIデバッグの根拠として利用できる、Oracleの実行ステップと変数値の記録：

![注文金額の計算行で停止したOracleのトレース解析](docs/screenshots/manual/ja/trace-debugging.png)

これらの画像は架空のデモデータで作成しています。接続先ラベルは匿名化しています。再現方法は[スクリーンショットの撮影手順とデモSQL](docs/SCREENSHOTS.md)をご覧ください。

## 接続設定

![日本語表示のMonaBase接続設定画面](docs/screenshots/login.png)

## 公式サイトとマニュアル

[`website/`](website/README.md)にあるAstro + Starlightプロジェクトで、日本語・英語のトップページと、画面ごとのマニュアルを管理しています。[はじめて使う](https://eijiikemura.github.io/monabase/ja/guides/getting-started/)、[トランザクション制御](https://eijiikemura.github.io/monabase/ja/guides/transaction-control/)、[お問い合わせ](https://eijiikemura.github.io/monabase/ja/guides/contact/)、[プライバシーポリシー](https://eijiikemura.github.io/monabase/ja/guides/privacy-policy/)などがあり、Oracle／PostgreSQL／MySQLの対応バッジも表示されます。ローカルプレビュー、`i18n:extract`、検証、GitHub Pagesへの公開方法は`website/README.md`をご覧ください。Webサイトの依存関係はデスクトップアプリとは独立しています。

## 開発環境の準備

デスクトップアプリはElectron 44を使用しています。Windows x64、macOS 13以上のApple Silicon（arm64）、Linux x64向け配布に対応する構成です。Linuxは次回リリースから追加し、Intel Mac・Linux arm64向けは提供しません。Linux上の共通・実DBテストも継続します。

Node.js 22.12以降、npm、およびDB操作を行うためのOracle・PostgreSQL・MySQLのいずれかの環境を用意してください。

```sh
npm ci
npm run dev
```

開発コマンドではViteとElectronを同時に起動します。Oracle・PostgreSQL・MySQLのいずれかを用意し、ログイン画面で接続を設定してください。OracleのOS認証には64bit版Oracle Clientが必要で、設定画面でそのフォルダーを選択します。SSHトンネル接続では初回にサーバーのフィンガープリントを確認します。保存済みのホスト鍵が変わると接続をブロックします。AIは任意機能で、使用時にはAI設定画面から互換エンドポイントとモデルを指定します。

SSH秘密鍵ファイルの上限は1MiB、PostgreSQLのカスタムCA証明書バンドルは4MiB、MySQLのCA証明書PEMは1MiBが上限です。通常ファイルへのシンボリックリンクも使用できます。アプリはこれらのファイルを読み取りますが、ファイルの内容やアクセス権は変更しません。

## 検証とビルド

```sh
npm run check
npm run build:renderer
```

`check`ではlint、TypeScriptの型チェック、テストスイートを実行します。テストではDBの模擬実装を使うため、通常は実DBを必要としません。レンダラーのビルドでは、デスクトップ用インストーラーを作成せずにWebアプリ部分を確認します。

```sh
npm run build
npm run build:win
# Linux x64環境で実行
npm run build:linux
```

これらのコマンドでデスクトップアプリの成果物を`release/`に作成します。CIはLinuxで共通テストを実行し、Windows・macOS・Linuxで展開済みアプリをビルド・検証します。別のワークフローでは、使い捨てのPostgreSQL／Oracle／MySQL環境とElectronサイドバー操作をテストします。詳細は[テストガイド](docs/TESTING.md)をご覧ください。インストーラー作成、署名、追加のDB・バージョン検証は[リリースチェックリスト](docs/RELEASE_CHECKLIST.md)に従います。

Windows向けにはインストーラー版とポータブル版のEXEを別々に作成します。Mac版も正式に提供します。Mac版はDeveloper ID署名・Apple公証済みDMGです。DMGを開き、MonaBaseをアプリケーションへ移し、DMGを取り出してから起動してください。詳細は[Mac配布手順](docs/MACOS_DISTRIBUTION.md)を参照してください。手動実行の**Prepare release**ワークフローでは、Windows x64とLinux x64のビルドを行い、GitHub Artifact Attestationsとチェックサムを生成して、**下書きのGitHub Release**に添付します。通常のpushだけではリリースは公開されません。バージョンタグ、公開、ダウンロード検証の手順は[リリース手順](docs/RELEASE_CHECKLIST.md#prepare-a-github-release)をご覧ください。Windows配布物はコード署名されておらず、AttestationはOSのコード署名の代わりにはなりません。Mac版はローカルで署名・公証したDMGとSHA256SUMS-mac-arm64を手動で添付します。手動Mac版にはGitHub Artifact Attestationは付与されません。

署名のないWindowsアプリはSmartScreenによって警告される場合があります。**続行する前に配布元とリリースファイルを確認**してください。SmartScreen全体を無効にしないでください。詳しくは[インストールガイド](https://eijiikemura.github.io/monabase/ja/guides/getting-started/)を参照してください。Microsoft Store版は、実際に公開されてから利用可能な配布方法として案内します。

Microsoft Store用AppXは `npm run build:store` で作成します。タイル画像とパッケージ内部の確認方法は[Store向け配布ガイド](docs/MICROSOFT_STORE.md)を参照してください。

## 設定とローカルデータ

言語設定が保存されていない場合、アプリはOSの言語に応じて日本語または英語を選択します。`settings.example.json`は設定例であり、自動読み込みされません。

ローカル設定、DBのGitワークスペース、AI履歴、トレース、リリース成果物はソース管理の対象から除外されます。デスクトップ版のDB・SSHのパスワードとAI APIキーは、保存時にOSのセキュアストレージを使って暗号化されます。セキュアストレージを利用できない場合、新しい資格情報は現在のセッションでのみ保持します。保存済みの資格情報を読み取れない場合も、そのデータを勝手に削除せず、設定画面に警告を表示します。Macではアプリや実行環境の更新後、キーチェーンへのアクセス許可を求められる場合があります。

設定、Gitワークスペース、AI履歴、トレースは、開発時にはプロジェクトの作業ディレクトリ、インストール版ではOSのアプリケーションデータディレクトリ、Windowsポータブル版ではランチャーのディレクトリを使用します。接続プロファイル、SQL履歴、AI接続設定は、いずれの起動形態でもOSのアプリケーションデータディレクトリを使用します。既存のワークスペースデータの移行時は、移行先にあるファイルを置き換えたり元データを削除したりせず、不足する旧データをコピーします。詳しくは[リリースガイド](docs/RELEASE_CHECKLIST.md#data-location-and-migration)を参照してください。

### 既存のトレース・PostgreSQL履歴ファイル

現在のトレースは、接続、スキーマ、オブジェクト種別、正確なオブジェクト名、PostgreSQLの入力引数型を区別して保存します。旧形式の`trace_NAME.json`ファイルは削除されずディスクに残ります。現在の接続に対応する記録が必要な場合は、トレースを再実行してください。PostgreSQLのルーチンに関するGit・AI履歴もオーバーロードを区別するようになりました。従来の名前だけによる履歴ファイルは保持され、新しい履歴は次の保存またはコミットから記録されます。詳しくは[識別情報と互換性](docs/ARCHITECTURE.md#routine-and-trace-identities)をご覧ください。

その他のDBソースオブジェクトでは、`.objects-v2`の下に衝突を起こしにくいファイル名を使用します。既存のSQLファイルはそのまま保持され、検証済みの旧定義はソース履歴に含まれます。詳しくは[Gitの保存と互換性](docs/ARCHITECTURE.md#git-failures)をご覧ください。

## 開発への参加

開発手順は[CONTRIBUTING.md](CONTRIBUTING.md)、コード構成は[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、翻訳ルールは[docs/INTERNATIONALIZATION.md](docs/INTERNATIONALIZATION.md)をご覧ください。

再現可能な不具合は[Issues](https://github.com/eijiikemura/monabase/issues)、使い方の質問や広い範囲の機能提案は[Discussions](https://github.com/eijiikemura/monabase/discussions)をご利用ください。サンプルやスクリーンショットには、接続資格情報、非公開のDB定義、個人情報、本番データを含めないでください。

## ライセンス

MonaBaseは[Apache License 2.0](LICENSE)で公開しています。第三者コンポーネントにはそれぞれのライセンスが適用されます。

Copyright 2026 eiji ikemura. 特に断りのない限り、このライセンスはMonaBase独自のソースコード、テスト、サンプル、ドキュメント、設定、画像・アートワークに適用されます。ソースファイルには短い著作権表示と`SPDX-License-Identifier: Apache-2.0`を記載しています。JSONやPNGなどコメントを記載できない形式も、このリポジトリの宣言とLICENSEファイルの対象です。既存の第三者の著作権表示やライセンスは引き続き適用されます。

公式サイト：[MonaBase](https://eijiikemura.github.io/monabase/) · [日本語マニュアル](https://eijiikemura.github.io/monabase/ja/guides/getting-started/) · [English manual](https://eijiikemura.github.io/monabase/guides/getting-started/)

## フィードバックとメンテナンス

このプロジェクトでは**Pull Requestを受け付けていません**。不具合は[Issues](https://github.com/eijiikemura/monabase/issues)、使い方の質問や機能アイデアは[Discussions](https://github.com/eijiikemura/monabase/discussions)をご利用ください。セキュリティ上の問題はGitHubの**非公開脆弱性報告**（Security → **Report a vulnerability**）から報告してください。詳しくは[SECURITY.md](SECURITY.md)と[CIのセキュリティ資料](docs/CI_SECURITY.md)を参照してください。

## お問い合わせ

- **不具合の報告：** [GitHub Issues](https://github.com/eijiikemura/monabase/issues)
- **使い方の質問・機能の提案：** [GitHub Discussions](https://github.com/eijiikemura/monabase/discussions)
- **セキュリティ上の脆弱性：** [GitHub Security](https://github.com/eijiikemura/monabase/security) → **Report a vulnerability**（非公開で報告。公開Issueには投稿しないでください）
- **その他の非公開相談：** [X @eijiikemura](https://x.com/eijiikemura)のDM。フォロー関係にかかわらずメッセージリクエストを受け付け、スパムフィルターで確認します。すべての問い合わせへの返信を保証するものではありません。Xアカウントを持たない方の一般相談向けに、メールやその他の非公開窓口は設けていません。

詳しくは[お問い合わせページ](https://eijiikemura.github.io/monabase/ja/guides/contact/)と[プライバシーポリシー](https://eijiikemura.github.io/monabase/ja/guides/privacy-policy/)をご覧ください。GitHub・Xのメッセージには、各サービスのプライバシーポリシーが適用されます。

英語での問い合わせには、AI翻訳を使って回答する場合があります。

**注意：** 公開Issue・Discussions・DMには、パスワード、APIキー、接続資格情報、非公開ソース、個人情報、機密性の高いDBデータを送らないでください。脆弱性は公開せず、非公開の報告機能を利用してください。

## ベクトル検索とLinux版

Oracle／PostgreSQLで、文章を意味で探すベクトル検索を利用できます。［表示］→［ベクトル検索］から、ローカルでの文章のベクトル化、チャンク管理、HNSW索引の確認、完全検索と近似検索の比較を行えます。初回だけモデルを明示的に取得し、その後は文章を外部へ送らずPC内でベクトルを生成します。既存の外部モデルのベクトルは数値のJSON配列で検索できます。

| DB | ベクトル検索の最低要件 | 実機確認環境 |
| --- | --- | --- |
| Oracle | Oracle Database 23ai（23.4以降）、COMPATIBLE ≥ 23.4.0。HNSWにはベクトルプールと索引作成権限も必要 | Oracle AI Database Free 23.26.3.0.0 |
| PostgreSQL | PostgreSQL 13以降＋pgvector 0.5.0以降（HNSW）。DB版に対応する拡張を接続先で有効化 | PostgreSQL 16.16＋pgvector 0.8.7 |

これは技術的な最低条件で、古い組合せの実機確認済みを意味しません。運用は保守対象のDBを推奨します。Oracleの追加機能では、さらに新しいRU／COMPATIBLEが必要な場合があります。MySQLのベクトル検索は対象外です。[要件の根拠と操作方法](docs/VECTOR_SEARCH.md#requirements)をご確認ください。

同じ検索プロファイルを、再開可能なバッチと認証付き検索APIでも利用できます。APIは初期停止・Bearer認証必須・専用の読み取り専用DB接続を使用し、LAN公開にはHTTPSも必要です。GUIの更新は手動Commit／Rollback、バッチは独立した接続で一定件数ごとにCommitします。

Linux向けには **x64のAppImageとtar.gz** を提供します。Ubuntu 24.04をCIビルドの基準とし、Linux arm64・他のディストリビューションは未検証です。[Releases](https://github.com/eijiikemura/monabase/releases)で配布ファイルと対象環境を確認してください。AppImageは実行権限とFUSE環境が必要で、FUSEを利用できない場合はtar.gzを展開して`./monabase`を起動できます。フォルダ全体を保持してください。

APIは`./monabase --vector-api`、バッチは`./monabase --vector-batch --job /absolute/job.json`で起動できます。画面を開かない場合もElectronの実行環境は必要です。画面セッションまたは管理された仮想ディスプレイと、解除済みのOS資格情報ストアを用意してください。ログアウト中のデーモン／サービスとしての動作は未検証です。`--no-sandbox`で保護を無効化する方法は案内しません。[Linux向け配布・運用手順](docs/LINUX_DISTRIBUTION.md)を参照してください。

### CLI専用サーバーからベクトル検索APIを提供する

ソースには、Electronや画面表示・OSキーチェーンを使わない専用Node.jsランタイムも用意しています。LinuxのCLI専用環境や、Windowsのタスクスケジューラからログオンなしで起動する構成で利用できます。Node.js 22.12以上が必要です。

```sh
node scripts/vector-server.cjs serve --config /absolute/private/server.json
```

デスクトップ版とは別の設定・状態フォルダを使い、認証情報はアクセス権で保護したファイルから読み込みます。このファイル方式はOSキーチェーンによる暗号化ではありません。通常起動でのモデル取得は行わず、専用読み取り専用DB接続・Bearer認証・LAN公開時のHTTPSを維持します。[設定作成・Linux常駐・Windowsタスク設定・停止の手順](docs/VECTOR_SERVER.md)をご確認ください。GitHub Releasesには専用サーバーのソースZIPも添付します。

### ベクトル検索のAI設定・オフライン利用・再生成

- **AIで設定を作る：** 目的と実際の列定義から依頼を準備し、指定JSONの回答を検証。変更前後を確認して同意すると、未保存の画面設定へ反映できます。AI未設定時も依頼ファイルを外部AIチャットへ渡し、回答JSONを読み込めます。反映だけでは保存・SQL/DDL・生成・Commit・API開始を実行しません。
- **別PCからモデルを持ち込む：** ネット接続可能なMonaBaseでモデルを準備し、設定された保存先フォルダ全体をコピー。オフラインPCのモデル保存先へ指定して適用します。ONNX本体だけでなく辞書・設定・`monabase-model.json`も必要です。専用ZIP取込ボタンはありません。通常の生成/検索/APIはキャッシュだけを使います。DB接続と、Nodeサーバーの場合は対象OS用の実行環境を別途準備してください。
- **モデルを固定する：** `Xenova/multilingual-e5-small`の版`761b726dd34fb83930e26aab4e9ac3899aa1fa78`を固定しています。登録文章と検索文は、同じモデルの版・対応する変換条件でベクトル化する必要があります。次元数だけを合わせても、異なるモデルのベクトルを混ぜて比較できません。［モデルを準備］は固定版を取得する操作で、最新版へ更新する操作ではありません。
- **登録済み文章を再生成する：** 少量は生成プレビュー（先頭最大5文書）、全体は新しいジョブIDのバッチで処理します。管理用コレクションでは同じ文章/モデル/チャンク条件は省略されます。全件強制作成ボタンはなく、モデル/版の選択・自動移行も未対応です。別モデル/版を使うには、対応アプリとプロファイル移行が必要です。

現在の公開先を安全に残すには、**変更前の結果を保存 → 新プロファイル・別コレクションを作成 → プレビュー確認 → 新規バッチ → 同じ質問で元文書を比較 → 索引確認 → APIを停止し公開プロファイルを変更 → 再起動**の順に進めます。DDLの暗黙Commitとバッチの独立Commitに注意し、戻せる旧環境を保持してください。新プロファイルではチャンクIDが変わるため、`SOURCE_ID`や本文を確認し、旧IDの期待値をそのまま流用しないでください。モデルの版が変わる場合は、先に対応版の移行手順を確認します。

[日英オンラインガイド](https://eijiikemura.github.io/monabase/ja/guides/vector-search/)／[詳細仕様](docs/VECTOR_SEARCH.md)／[専用APIサーバーの運用](docs/VECTOR_SERVER.md)
