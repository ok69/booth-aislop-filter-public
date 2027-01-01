// ミルシグ for BOOTH — popup
(function () {
  "use strict";

  var statsEl = document.getElementById("stats");
  var noteEl = document.getElementById("note");

  function sendToTab(msg, cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (!tabs[0]) { cb(null); return; }
      chrome.tabs.sendMessage(tabs[0].id, msg, function (resp) {
        cb(chrome.runtime.lastError ? null : resp);
      });
    });
  }

  function render(stats) {
    if (!stats) {
      statsEl.innerHTML = "このタブはBOOTHの商品一覧ページではありません。";
      noteEl.textContent = "BOOTHのカテゴリ、キーワード検索、タグ検索の一覧を開いてください。";
      return;
    }
    var backendLabel = stats.backend === "jev" ? "Jev"
      : stats.backend === "laya" ? "Laya（実験的）"
      : stats.backend === "chat" ? "会話型API" : "ルールのみ";
    statsEl.innerHTML =
      "<b>" + stats.total + "</b> 件中 <b>" + stats.hidden + "</b> 件非表示・<b>" +
      stats.borderline + "</b> 件要確認<br>" +
      (stats.modelConfigured && stats.mode !== "heuristic" ? "AI連携：" + backendLabel : "基本の一覧整理") +
      " ／ 一覧整理: " + (stats.enabled ? "ON" : "OFF");
    noteEl.textContent = !stats.enabled ? "一覧整理はOFFです。" :
      stats.mode === "heuristic" || !stats.modelConfigured ? "追加設定なしで利用できます。AI連携は任意です。" :
      [stats.modeLabel, stats.backendLabel, "判定済み "+stats.completed+"件", "判定中 "+stats.pending+"件", "判定不能 "+stats.failed+"件"].join("・");
    noteEl.className = "note";
    document.getElementById("rejudge").hidden = !stats.enabled || stats.mode === "heuristic" || !stats.modelConfigured;

  }

  sendToTab({ type: "getStats" }, render);

  document.getElementById("rejudge").addEventListener("click", function () {
    sendToTab({ type: "rejudgeModel" }, function () {
      setTimeout(function () { sendToTab({ type: "getStats" }, render); }, 1500);
    });
  });

  document.getElementById("toggle").addEventListener("click", function () {
    sendToTab({ type: "getStats" }, function (stats) {
      if (!stats) return;
      sendToTab({ type: "setEnabled", enabled: !stats.enabled }, function () {
        sendToTab({ type: "getStats" }, render);
      });
    });
  });

  document.getElementById("options").addEventListener("click", function () {
    chrome.runtime.openOptionsPage();
  });
})();
