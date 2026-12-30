// BOOTH AISLOPフィルター — options page (v0.2.1)
(function () {
  "use strict";

  var statusEl = document.getElementById("status");

  function showStatus(el, text, ok) {
    el.textContent = text;
    el.className = ok ? "ok" : "err";
  }

  function radioVal(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : "";
  }

  function setRadio(name, value) {
    var el = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
    if (el) el.checked = true;
  }

  function load() {
    chrome.storage.sync.get(
      {
        mode: "hybrid", backend: "jev",
        jevBaseUrl: "https://api.typesafe.ai/v1", jevModel: "jev-latest",
        layaBaseUrl: "http://127.0.0.1:8000/v1", layaModel: "laya-multilingual",
        llmBaseUrl: "https://api.sakana.ai/v1", llmModel: "fugu-max",
        rules: { r1: true, r2: true, r3: true, r4: true, r5: true, r6: true },
        r6Threshold: 8, autoHideConfidence: 0.7, cacheTtlHours: 24,
        borderlineBehavior: "badge", hideStyle: "collapse", panelVerbosity: "full",
      },
      function (s) {
        setRadio("mode", s.mode || "hybrid");
        setRadio("backend", s.backend || "jev");
        document.getElementById("jevBaseUrl").value = s.jevBaseUrl || "";
        document.getElementById("jevModel").value = s.jevModel || "";
        document.getElementById("layaBaseUrl").value = s.layaBaseUrl || "";
        document.getElementById("layaModel").value = s.layaModel || "";
        document.getElementById("llmBaseUrl").value = s.llmBaseUrl || "";
        document.getElementById("llmModel").value = s.llmModel || "";
        var rules = s.rules || {};
        ["r1", "r2", "r3", "r4", "r5", "r6"].forEach(function (k) {
          document.getElementById("rule-" + k).checked = rules[k] !== false;
        });
        document.getElementById("r6Threshold").value = s.r6Threshold || 8;
        var conf = typeof s.autoHideConfidence === "number" ? s.autoHideConfidence : 0.7;
        document.getElementById("autoHideConfidence").value = conf;
        document.getElementById("autoHideConfidenceVal").textContent = conf.toFixed(2);
        document.getElementById("cacheTtlHours").value =
          String(typeof s.cacheTtlHours === "number" ? s.cacheTtlHours : 24);
        document.getElementById("borderlineBehavior").value = s.borderlineBehavior || "badge";
        document.getElementById("hideStyle").value = s.hideStyle || "collapse";
        document.getElementById("panelVerbosity").value = s.panelVerbosity || "full";
      }
    );
    chrome.storage.local.get({ jevApiKey: "", llmApiKey: "" }, function (l) {
      document.getElementById("jevApiKey").value = l.jevApiKey || "";
      document.getElementById("llmApiKey").value = l.llmApiKey || "";
    });
  }

  document.getElementById("autoHideConfidence").addEventListener("input", function (ev) {
    document.getElementById("autoHideConfidenceVal").textContent =
      parseFloat(ev.target.value).toFixed(2);
  });

  document.getElementById("save").addEventListener("click", function () {
    var rules = {};
    ["r1", "r2", "r3", "r4", "r5", "r6"].forEach(function (k) {
      rules[k] = document.getElementById("rule-" + k).checked;
    });
    var r6t = parseInt(document.getElementById("r6Threshold").value, 10);
    if (isNaN(r6t) || r6t < 2) r6t = 8;
    if (r6t > 30) r6t = 30;
    var conf = parseFloat(document.getElementById("autoHideConfidence").value);
    if (isNaN(conf) || conf < 0.5) conf = 0.5;
    if (conf > 0.95) conf = 0.95;
    var ttl = parseInt(document.getElementById("cacheTtlHours").value, 10);
    if ([6, 24, 72, 168].indexOf(ttl) === -1) ttl = 24;
    chrome.storage.sync.set(
      {
        mode: radioVal("mode"),
        backend: radioVal("backend"),
        jevBaseUrl: document.getElementById("jevBaseUrl").value.trim().replace(/\/+$/, ""),
        jevModel: document.getElementById("jevModel").value.trim(),
        layaBaseUrl: document.getElementById("layaBaseUrl").value.trim().replace(/\/+$/, ""),
        layaModel: document.getElementById("layaModel").value.trim(),
        llmBaseUrl: document.getElementById("llmBaseUrl").value.trim().replace(/\/+$/, ""),
        llmModel: document.getElementById("llmModel").value.trim(),
        rules: rules,
        r6Threshold: r6t,
        autoHideConfidence: conf,
        cacheTtlHours: ttl,
        borderlineBehavior: document.getElementById("borderlineBehavior").value,
        hideStyle: document.getElementById("hideStyle").value,
        panelVerbosity: document.getElementById("panelVerbosity").value,
      },
      function () {
        chrome.storage.local.set(
          {
            jevApiKey: document.getElementById("jevApiKey").value.trim(),
            llmApiKey: document.getElementById("llmApiKey").value.trim(),
          },
          function () {
            showStatus(statusEl, "保存しました。BOOTHのページをリロードすると反映されます。", true);
          }
        );
      }
    );
  });

  function testSystemOne(kind) {
    var baseEl = document.getElementById(kind + "BaseUrl");
    var modelEl = document.getElementById(kind + "Model");
    var statusTarget = document.getElementById(kind === "jev" ? "statusJev" : "statusLaya");
    var baseUrl = baseEl.value.trim().replace(/\/+$/, "");
    var model = modelEl.value.trim();
    var apiKey = kind === "jev" ? document.getElementById("jevApiKey").value.trim() : "";
    if (!baseUrl || !model) {
      showStatus(statusTarget, "Base URL とモデルを入力してください。", false);
      return;
    }
    if (kind === "jev" && !apiKey) {
      showStatus(statusTarget, "APIキーを入力してください。", false);
      return;
    }
    showStatus(statusTarget, "接続テスト中…（1問だけ判定を投げます）", true);
    chrome.runtime.sendMessage(
      { type: "testSystemOne", baseUrl: baseUrl, apiKey: apiKey, model: model },
      function (resp) {
        if (!resp) {
          showStatus(statusTarget, "応答がありませんでした。", false);
          return;
        }
        if (resp.ok) {
          showStatus(
            statusTarget,
            "接続OK。モデル: " + resp.model + "、応答 " + resp.ms + "ms、テスト判定: " + resp.probe,
            true
          );
        } else {
          showStatus(statusTarget, "接続失敗: " + (resp.error || "不明なエラー"), false);
        }
      }
    );
  }

  document.getElementById("testJev").addEventListener("click", function () {
    testSystemOne("jev");
  });

  document.getElementById("testLaya").addEventListener("click", function () {
    testSystemOne("laya");
  });

  document.getElementById("testChat").addEventListener("click", function () {
    var baseUrl = document.getElementById("llmBaseUrl").value.trim().replace(/\/+$/, "");
    var apiKey = document.getElementById("llmApiKey").value.trim();
    var statusTarget = document.getElementById("statusChat");
    if (!baseUrl || !apiKey) {
      showStatus(statusTarget, "Base URL と APIキーを入力してください。", false);
      return;
    }
    showStatus(statusTarget, "接続テスト中…", true);
    chrome.runtime.sendMessage(
      { type: "testChat", baseUrl: baseUrl, apiKey: apiKey },
      function (resp) {
        if (!resp) {
          showStatus(statusTarget, "応答がありませんでした。", false);
          return;
        }
        if (resp.ok) {
          showStatus(
            statusTarget,
            "接続OK。利用可能モデル（先頭20件）: " + (resp.models.length ? resp.models.join(", ") : "（一覧が空でした）"),
            true
          );
        } else {
          showStatus(statusTarget, "接続失敗: " + (resp.error || "不明なエラー"), false);
        }
      }
    );
  });

  load();
})();
