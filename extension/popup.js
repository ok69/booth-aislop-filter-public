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
      (stats.modelConfigured && stats.mode !== "heuristic" ? "AI連携：" + backendLabel : "基本フィルター") +
      " ／ フィルター: " + (stats.enabled ? "ON" : "OFF");
    noteEl.textContent = stats.mode === "heuristic" || !stats.modelConfigured ? "追加設定なしで利用できます。AI連携は任意です。" : "AI連携：設定済み（" + backendLabel + "）";
    noteEl.className = "note";
    document.getElementById("rejudge").hidden = stats.mode === "heuristic" || !stats.modelConfigured;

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
