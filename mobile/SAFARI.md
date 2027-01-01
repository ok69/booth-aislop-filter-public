# iPhone・iPadでミルシグを導入・更新

Safari向けのモバイル試用版です。PCのChrome拡張とは別にインストールします。

## 1. 最初にUserscriptsを用意

[App StoreのUserscripts](https://apps.apple.com/jp/app/userscripts/id1463298887)をインストールして一度開き、スクリプト保存フォルダを指定します。設定アプリのSafariの機能拡張でUserscriptsを有効にします。すでに利用している場合はこの手順は不要です。

## 2. Safariで最新版を開く

[ミルシグ for BOOTH（モバイル試用版）を開く](https://raw.githubusercontent.com/ok69/mirusig-booth-assist/mobile-trial/mobile/mirusig-mobile.user.js)

英数字のコードが表示されるのは正常です。コピーや編集は不要です。Safariのアドレスバー横のページメニューを開き、**Userscripts**を選んでください。

<img src="safari-guide-assets/01-safari-menu.jpg" alt="SafariページメニューのUserscripts項目" width="320">

## 3. インストールまたは再インストール

すでに導入済みなら、緑の **Userscript Installed: Tap to re-install** をタップします。初回はUserscriptsが表示するインストール案内をタップします。

<img src="safari-guide-assets/02-reinstall.png" alt="Userscriptsの緑色のTap to re-install案内" width="320">

## 4. 内容を確認してインストール

「Install Userscript」に「ミルシグ for BOOTH（モバイル試用版）」が表示され、実行対象がBOOTHの日本語商品一覧であることを確認してください。右上の青いチェックで完了します。

<img src="safari-guide-assets/03-confirm-install.png" alt="インストール確認画面と右上の青いチェック" width="320">

キャプチャはiPhoneでのv0.1.4更新時の実画面です。最新版でも登録名と更新操作は同じです。画面の外観はiOS/Userscriptsのバージョンによって異なる場合があります。

## 5. BOOTHの商品一覧を開く

[BOOTHのVRChat新着一覧](https://booth.pm/ja/search/VRChat?sort=new)をSafariで開きます。必要に応じてUserscriptsにBOOTHでの実行を許可し、ページを再読み込みしてください。

一覧上部にミルシグの操作欄が表示されます。v0.1.5以降はON/OFFボタンの下に実行中の版（例：v0.1.5）が表示されます。コードのページに書いてある版だけでなく、実際の一覧上の版を確認してください。

- 旧版から更新した場合：操作欄の「プロファイル管理」→「未登録のプリセットを追加」で、既存の設定を残して13種類のフィルタープリセットを使えます。
- 一覧にミルシグが出ない場合：SafariのページメニューでUserscriptsが有効か確認し、BOOTHを再読み込みします。旧版の表示しか出ない場合は、手順2〜4で再インストールし、BOOTHタブを閉じて新しく開いてください。
- スマホ試用版にはAI連携・投票機能はありません。端末内で商品一覧を整理します。

[モバイル版の機能と注意事項](README.md)
