// BOOTH AISLOPフィルター — popup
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
      statsEl.innerHTML = "このタブはBOOTHの新着・検索ページではありません。";
      noteEl.textContent = "https://booth.pm/ja/browse/… を開いてください。";
      return;
    }
    var backendLabel = stats.backend === "jev" ? "Jev"
      : stats.backend === "laya" ? "Laya（実験的）"
      : stats.backend === "chat" ? "LLM" : "ヒューリスティック";
    statsEl.innerHTML =
      "<b>" + stats.total + "</b> 件中 <b>" + stats.hidden + "</b> 件非表示・<b>" +
      stats.borderline + "</b> 件要確認<br>" +
      "モード: " + (stats.modeLabel || stats.mode) + " ／ バックエンド: " + backendLabel +
      " ／ フィルター: " + (stats.enabled ? "ON" : "OFF");
    noteEl.textContent = stats.mode === "heuristic" ? "ヒューリスティックのみ（モデル不使用）"
      : stats.modelConfigured
      ? "モデル連携：設定済み（" + backendLabel + "）"
      : "モデル連携：未設定（設定ページで base URL・モデル・APIキーを入力）";
    noteEl.className = "note" + (stats.mode === "heuristic" || stats.modelConfigured ? "" : " warn");
    document.getElementById("rejudge").textContent =
      stats.mode === "heuristic" ? "モデルで再判定する（モードがヒューリスティックのみです）" : "モデルで再判定する";
  }

  sendToTab({ type: "getStats" }, render);

  document.getElementById("rejudge").addEventListener("click", function () {
    sendToTab({ type: "rejudgeLLM" }, function () {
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
