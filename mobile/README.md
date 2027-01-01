# ミルシグ モバイル試用版 0.1.5

BOOTH非公式。R1〜R6の端末内ルールをPC版と共用します。AI、投票、個人学習、APIキー、別端末との設定同期は今回の対象外です。公開商品の一覧だけに適用し、商品詳細や購入画面は変更しません。

## インストール

**[iPhone・iPadのSafari導入・更新（実画面付き）](SAFARI.md)**

[モバイル版スクリプトを開く（0.1.5）](https://raw.githubusercontent.com/ok69/mirusig-booth-assist/mobile-trial/mobile/mirusig-mobile.user.js)

すでに導入済みの場合：Safariでは同じリンクを開いてUserscriptsから再インストール、AndroidではFirefox/Violentmonkeyから更新してください。設定・スクリプト名はそのまま引き継ぎます。

- iPhone/iPad: Safari + [Userscripts](https://apps.apple.com/jp/app/userscripts/id1463298887)。アプリを一度開いて保存フォルダーを指定し、Safariの機能拡張を有効化。配布 `mirusig-mobile.user.js` をSafariで開き、Userscriptsのメニューから追加します。ファイルとして保存して指定フォルダーへ置く方法もあります。BOOTH上でこのサイトへの実行を許可してください。
- Android: Firefox + [Violentmonkey](https://addons.mozilla.org/ja/android/addon/violentmonkey/)。アドオンを有効にし、配布ファイルをFirefoxで開いて追加します。
- [VRChat新着](https://booth.pm/ja/search/VRChat?sort=new)を開きます。

ユーザースクリプト管理アプリ自体の権限は、そのアプリの案内を確認してください。ミルシグの実行範囲はBOOTHの日本語一覧のみです。判定データは外部送信せず、公開商品画像はBOOTHの画像CDNから表示します。端末内にオン・オフ、強さ、個別・ショップの非表示、目的別プロファイル、実績表示の設定と確認済みの公開スキ！件数を保存します。

## 操作

- ON/OFFで一覧を切り替えます。OFFですべて戻ります。
- 標準は同一ショップ8件・境界例も非表示。控えめは8件・境界例は表示、強めは6件・境界例も非表示。
- 「隠す」「店ごと隠す」、下部の非表示一覧の「戻す」「解除」。ショップ非表示の解除後も、現在の一覧の自動ルールは有効です。非表示は商品の品質評価ではありません。
- PC版の設定や投票は共有されません。複数タブの同時編集は未検証です。

## 開発・動作確認

`node mobile/build.cjs` で3つの共通ルールソースとモバイルUIを連結して生成します。外部依存の読み込みはありません。生成物はそのままインストールできます。

2027-01-01、Windows Edge Chromiumのモバイルエミュレーション：
- Node既存回帰93/93。
- 320 CSS pxの合成一覧16/16（ON/OFF、元位置復元、ショップ操作、再読込、追加カード、外側セクション、二重挿入なし、横幅、スキ！ボタン、詳細非適用、余分なBOOTHリクエストなし）。
- ログアウトした実BOOTH VRChat新着（HTTP 200、412 CSS px）：60件取得、24件非表示、OFFで0件、再ONで24件、横スクロールなし。
- iOS Safari・Android Firefox実機、各ユーザースクリプト管理アプリへの実インストールは未確認です。
- 実BOOTHの画像はリポジトリへ収録しません。

合成試験: Playwrightを利用できる環境で `node tests/test-mobile-userscript.cjs`。必要なら環境変数 PLAYWRIGHT_MODULE / BROWSER_EXECUTABLE を指定します。
## 0.1.1: 非表示一覧にサムネイル

- BOOTH一覧に元から含まれる画像（商品IDが一致するBOOTH CDNのみ）を、非表示一覧を開いたときに遅延表示。欠落・読込失敗は文字だけで表示。商品詳細への追加リクエストなし。「一覧へ戻る」も追加。
- 0.1.0からの更新は[試用版配布リンク](https://raw.githubusercontent.com/ok69/mirusig-booth-assist/mobile-trial/mobile/mirusig-mobile.user.js)をSafariで開き、Userscriptsの「Tap to re-install」を選択。同じ名前/保存キーの置換なので初期設定は不要。0.1.1から更新URLを付与。配布枝 mobile-trial は検証済み版だけを指す。iPhone実機で更新後の設定引継ぎを利用者が確認済み。
- Userscriptsの[インストール実装](https://github.com/quoid/userscripts/blob/dfd3a174abab228c082434d53be58c4acf481404/xcode/Ext-Safari/Functions.swift#L1890-L1950)は同じ名前で再インストールと判定・同名ファイルへ保存。[設定保存実装](https://github.com/quoid/userscripts/blob/dfd3a174abab228c082434d53be58c4acf481404/src/ext/content-scripts/api.js#L1-L28)のファイル名と設定キーも不変。
- 2027-01-01、同じ旧版からの設定引継ぎ、二重注入防止、閉じた一覧に画像なし、不正なURL・商品ID不一致を拒否、横幅320px、個別復元、更新メタデータ計7/7。既存モバイル16/16・Node93/93。ログアウトした実BOOTHのiPhone幅390pxエミュレーション：60件取得、強め16件非表示、16/16サムネイル表示、個別復元で15件、OFFで0件、横スクロールなし。商品詳細リクエスト0。
- 0.1.0のiPhone実機では60件中19件非表示と理由一覧の表示を確認済み。0.1.1のiPhone実機は2027-01-01 14:46に更新・設定引継ぎを利用者が確認。Android実機は未確認。複数タブの同時設定保存は、同じ保存スナップショットの後勝ちで一方の変更を消すケースが合成試験で再現。今回の画像変更では保存方式を変更していない。

## 0.1.2：目的別プロファイル
一覧上部で閲覧目的を切り替え、プロファイル管理からJSONやLLMへの依頼文を書き出せます。PC版と共通形式で、既存のON/OFF・強さ・個別非表示・ショップ非表示の保存先は変更しません。[仕様・使い方・検証](../docs/filter-profile-format.md)。
### 実績表示
「実績表示の設定」から1商品のスキ！数（既定5,000以上）と目印の有無を変更できます。確認済みの公開情報のみを使い、ショップごとの最大の観測件数を端末内に保持します。追加通信はなく、フィルター判定には影響しません。iPhone/Android実機は未確認です。

## 0.1.4：閲覧目的プリセットを13種に拡張
BOOTHのカテゴリと関連タグを参考に、アバター本体・衣装・髪型・アクセサリー・メイク・ポーズ・ギミック・小道具・ワールド・制作ツールの候補を追加。プロファイル管理の「未登録のプリセットを追加」で既存設定を維持したまま追加できます。タグの直接取得や商品詳細の追加通信はありません。実機受入前の公開試用版です。

Windows Node 14+87合格。隔離Edgeモバイル模擬ユーザースクリプト16/16、サムネ7/7、プロファイル11/11、実績7/7、合計41/41。既存設定追加操作と実髪型カテゴリをテスト。初回プロファイル試験は旧設定fixtureのカテゴリ欠落を補い再実行して合格。iPhone/Android実機は未確認、2027-01-01 22:48 JST、運営者の指示により試用配布先 mobile-trial を0.1.4へ更新。iPhone/Android実機の確認は別途行います。

## 0.1.5：実行中のバージョン表示
一覧のミルシグON/OFFボタンに実行中の版を表示します。スクリプト名と保存キーは維持し、更新後も設定を引き継ぎます。実機で使用中の版を識別するための追加です。
