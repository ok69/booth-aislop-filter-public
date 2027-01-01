# ミルシグ モバイル試用版 0.1.0

BOOTH非公式。R1〜R6の端末内ルールをPC版と共用します。AI、投票、個人学習、APIキー、別端末との設定同期は今回の対象外です。公開商品の一覧だけに適用し、商品詳細や購入画面は変更しません。

## インストール

- iPhone/iPad: Safari + [Userscripts](https://apps.apple.com/jp/app/userscripts/id1463298887)。アプリを一度開いて保存フォルダーを指定し、Safariの機能拡張を有効化。配布 `mirusig-mobile.user.js` をSafariで開き、Userscriptsのメニューから追加します。ファイルとして保存して指定フォルダーへ置く方法もあります。BOOTH上でこのサイトへの実行を許可してください。
- Android: Firefox + [Violentmonkey](https://addons.mozilla.org/ja/android/addon/violentmonkey/)。アドオンを有効にし、配布ファイルをFirefoxで開いて追加します。
- [VRChat新着](https://booth.pm/ja/search/VRChat?sort=new)を開きます。

ユーザースクリプト管理アプリ自体の権限は、そのアプリの案内を確認してください。ミルシグの実行範囲はBOOTHの日本語一覧のみです。ミルシグ自身は外部通信せず、保存するのはオン・オフ、強さ、個別およびショップの非表示設定だけです。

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
