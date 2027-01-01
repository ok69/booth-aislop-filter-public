// ミルシグ for BOOTH — options page
(function () {
  "use strict";

  var statusEl = document.getElementById("status");
  var blockedShopsEl = document.getElementById("blockedShops");
  var labelStatsEl = document.getElementById("labelStats");
  var statusLabelsEl = document.getElementById("statusLabels");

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

  var credentialError=false,credentialReady=false;
  var credentialNames=["jevApiKey","llmApiKey"],legacyPreferenceToken="";
  var views=["Basic","Votes","Advanced"];
  function showView(selected){views.forEach(function(v){document.getElementById("view"+v).hidden=v!==selected;document.getElementById("nav"+v).setAttribute("aria-pressed",String(v===selected));});document.getElementById("generalSave").hidden=selected==="Votes";}
  views.forEach(function(v){document.getElementById("nav"+v).addEventListener("click",function(){showView(v);});});
  showView(new URLSearchParams(location.search).get("view")==="votes"?"Votes":"Basic");
  function updateBackendPanels(){var k=radioVal("backend");["Jev","Laya","Chat"].forEach(function(v){document.getElementById("backend"+v).hidden=v.toLowerCase()!==k;});}
  document.querySelectorAll('input[name="backend"]').forEach(function(el){el.addEventListener("change",updateBackendPanels);});
  var savedOrigins={},preserveKeys={};
  function originFor(kind){
    return BoothEndpointAccess.origin(document.getElementById(kind+"BaseUrl").value.trim());
  }
  function requireReentry(kind){
    var field=document.getElementById(kind+"ApiKey");
    field.value="";
    field.placeholder="接続先を確認してキーを再入力";
    preserveKeys[kind]=true;
    document.getElementById("credentialStatus").textContent="接続先が変わったか、旧キーの接続先が未確認です。使用するキーを再入力して保存してください。";
  }
  ["jev","llm"].forEach(function(kind){
    document.getElementById(kind+"BaseUrl").addEventListener("input",function(){
      if(savedOrigins[kind]!==originFor(kind) && document.getElementById(kind+"ApiKey").value)requireReentry(kind);
    });
    document.getElementById(kind+"ApiKey").addEventListener("input",function(){
      savedOrigins[kind]=originFor(kind);
      preserveKeys[kind]=false;
    });
  });
  function describeLaya(){
    var origin=originFor("laya");
    var local=origin && ["127.0.0.1","localhost"].includes(new URL(origin).hostname);
    document.getElementById("layaDestination").textContent=!origin?"接続先を確認してください。":
      (local?"このPCで判定します。":"外部に商品情報を送信します。")+" 接続先 "+origin;
  }
  document.getElementById("layaBaseUrl").addEventListener("input",describeLaya);
  function loadCredentials(){
    chrome.runtime.sendMessage({type:"credentialEditor"},function(r){
      credentialReady=true;credentialError=!r||!r.ok;legacyPreferenceToken=r&&r.credentials?r.credentials.preferenceToken||"":"";
      credentialNames.forEach(function(k){var el=document.getElementById(k);el.value=r&&r.credentials?r.credentials[k]||"":"";el.disabled=credentialError;});
      var note=document.getElementById("credentialStatus");
      note.textContent=credentialError?"保存済み認証情報を読み出せません。ルールだけの判定は使えます。キーを再設定する場合はリセットしてください。":"認証情報はこのブラウザー内で暗号化保存されます。次回起動時の再入力は不要です。";
      document.getElementById("credentialReset").hidden=!credentialError;
      ["jev","llm"].forEach(function(kind){
        savedOrigins[kind]=r&&r.credentials&&r.credentials[kind+"Origin"];
        preserveKeys[kind]=false;
        if(document.getElementById(kind+"ApiKey").value && (!savedOrigins[kind] || savedOrigins[kind]!==originFor(kind)))requireReentry(kind);
      });
    });
  }
  document.getElementById("credentialReset").addEventListener("click",function(){
    if(!window.confirm("暗号化された認証情報を初期化します。APIキーを再入力できることを確認してください。続行しますか？"))return;
    chrome.runtime.sendMessage({type:"credentialSave",credentials:{},reset:true},function(r){
      if(r&&r.ok)loadCredentials();else showStatus(statusEl,"認証情報の初期化に失敗しました。",false);
    });
  });
  function load() {
    chrome.storage.sync.get(
      {
        mode: "hybrid", backend: "jev",
        jevBaseUrl: "https://api.typesafe.ai/v1", jevModel: "jev-latest",
        layaBaseUrl: "http://127.0.0.1:8000/v1", layaModel: "laya-multilingual",
        llmBaseUrl: "https://api.sakana.ai/v1", llmModel: "fugu-max",
        rules: { r1: true, r2: true, r3: true, r4: true, r5: true, r6: true, r7: false },
        shopAchievementEnabled: true, shopAchievementThreshold: 5000, r6Threshold: 8, autoHideConfidence: 0.7, modelHidePolicy: "review", cacheTtlHours: 24,
        borderlineBehavior: "badge", hideStyle: "bottom", panelVerbosity: "full",
      },
      function (s) {
        setRadio("mode", BoothSlopJudgment.modeFor(s));
        setRadio("backend", s.backend || "jev");updateBackendPanels();
        document.getElementById("jevBaseUrl").value = s.jevBaseUrl || "";
        document.getElementById("jevModel").value = s.jevModel || "";
        document.getElementById("layaBaseUrl").value = s.layaBaseUrl || "";
        describeLaya();
        document.getElementById("layaModel").value = s.layaModel || "";
        document.getElementById("llmBaseUrl").value = s.llmBaseUrl || "";
        document.getElementById("llmModel").value = s.llmModel || "";
        var rules = s.rules || {};
        ["r1", "r2", "r3", "r4", "r5", "r6", "r7"].forEach(function (k) {
          document.getElementById("rule-" + k).checked = k === "r7" ? rules[k] === true : rules[k] !== false;
        });
        document.getElementById("r6Threshold").value = s.r6Threshold || 8;
        document.getElementById("shopAchievementEnabled").checked = s.shopAchievementEnabled !== false;
        document.getElementById("shopAchievementThreshold").value = Number.isSafeInteger(s.shopAchievementThreshold) && s.shopAchievementThreshold>=1 && s.shopAchievementThreshold<=1000000000 ? s.shopAchievementThreshold : 5000;
        document.getElementById("modelHidePolicy").value = ["review","threshold","legacy-chat"].includes(s.modelHidePolicy) ? s.modelHidePolicy : "review";
        var conf = typeof s.autoHideConfidence === "number" ? s.autoHideConfidence : 0.7;
        document.getElementById("autoHideConfidence").value = conf;
        document.getElementById("autoHideConfidenceVal").textContent = conf.toFixed(2);
        document.getElementById("cacheTtlHours").value =
          String(typeof s.cacheTtlHours === "number" ? s.cacheTtlHours : 24);
        document.getElementById("borderlineBehavior").value = s.borderlineBehavior || "badge";
        document.getElementById("hideStyle").value = s.hideStyle || "bottom";
        document.getElementById("panelVerbosity").value = s.panelVerbosity || "full";
        loadCredentials();
      }
    );
  }

  document.getElementById("autoHideConfidence").addEventListener("input", function (ev) {
    document.getElementById("autoHideConfidenceVal").textContent =
      parseFloat(ev.target.value).toFixed(2);
  });

  document.getElementById("save").addEventListener("click", function () {
    if(!credentialReady){showStatus(statusEl,"認証情報を読み込み中です。もう一度お試しください。",false);return;}
    var rules = {};
    ["r1", "r2", "r3", "r4", "r5", "r6", "r7"].forEach(function (k) {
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
    var achievementThreshold = Number(document.getElementById("shopAchievementThreshold").value);
    if (!Number.isSafeInteger(achievementThreshold) || achievementThreshold < 1 || achievementThreshold > 1000000000) {showStatus(statusEl,"実績ありの基準は1以上の整数で入力してください。",false);return;}
    var config=      {
        shopAchievementEnabled: document.getElementById("shopAchievementEnabled").checked,
        shopAchievementThreshold: achievementThreshold,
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
        modelHidePolicy: document.getElementById("modelHidePolicy").value,
        cacheTtlHours: ttl,
        borderlineBehavior: document.getElementById("borderlineBehavior").value,
        hideStyle: document.getElementById("hideStyle").value,
        panelVerbosity: document.getElementById("panelVerbosity").value,
      };
    var secretValues={preferenceToken:legacyPreferenceToken};["jev","llm"].forEach(function(kind){
      var key=kind+"ApiKey",value=document.getElementById(key).value.trim();
      if(value && savedOrigins[kind] && savedOrigins[kind]!==originFor(kind))requireReentry(kind);
      if(!preserveKeys[kind]){
        secretValues[key]=value;
        secretValues[kind+"Origin"]=savedOrigins[kind]||originFor(kind);
      }
    });
    function persist(){
      function settingsWrite(){chrome.storage.sync.set(config,function(){
        if(chrome.runtime.lastError){showStatus(statusEl,"設定を保存できませんでした。",false);return;}
        showStatus(statusEl,"保存しました。",true);
      });}
      if(credentialError){settingsWrite();return;}
      chrome.runtime.sendMessage({type:"credentialSave",credentials:secretValues,config:config},function(r){
        if(!r||!r.ok){showStatus(statusEl,"認証情報を暗号化保存できませんでした。",false);return;}
        showStatus(statusEl,"保存しました。",true);
      });
    }
    var mode=radioVal("mode"),backend=radioVal("backend");
    if(mode==="heuristic"){persist();return;}
    var kind=backend==="chat"?"llm":backend;
    if(preserveKeys[kind]){showStatus(statusEl,"接続先を確認し、APIキーを再入力してください。",false);return;}
    var base=document.getElementById(kind+"BaseUrl").value.trim();
    var model=document.getElementById(kind+"Model").value.trim();
    var key=kind==="laya"?"local":document.getElementById(kind+"ApiKey").value.trim();
    if(!base||!model||!key){persist();return;}
    BoothEndpointAccess.requestFor(base,chrome,function(ok){
      if(ok)persist();
      else showStatus(statusEl,"接続先の許可が必要です。HTTPSまたはローカルHTTPを指定するか、ルールのみを選んでください。",false);
    });
  });

  // Bind each probe and its status to the inputs that were tested.
  ["Jev","Laya","Chat"].forEach(function(label){
    var status=document.getElementById("status"+label);
    var kind=label==="Chat"?"llm":label.toLowerCase();
    ["BaseUrl","Model","ApiKey"].forEach(function(field){
      var input=document.getElementById(kind+field);
      if(input)input.addEventListener("input",function(){
        status.currentProbe=null;
        status.textContent="";
      });
    });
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
    var probe=statusTarget.currentProbe={};
    BoothEndpointAccess.requestFor(baseUrl,chrome,function(allowed){
    if(statusTarget.currentProbe!==probe)return;
    if(!allowed){showStatus(statusTarget,"接続先が許可されていません。",false);return;}
    showStatus(statusTarget, "接続テスト中…（1件だけ試しに判定します）", true);
    chrome.runtime.sendMessage(
      { type: "testSystemOne", baseUrl: baseUrl, apiKey: apiKey, keyOrigin:savedOrigins[kind], model: model },
      function (resp) {
        if(statusTarget.currentProbe!==probe)return;
        if (!resp) {
          showStatus(statusTarget, "応答がありませんでした。", false);
          return;
        }
        if (resp.ok) {
          showStatus(
            statusTarget,
            "接続OK。テスト商品1件の回答を確認しました。指定 " + model + "、応答側のモデル名 " + (resp.model || "記載なし") + "（" + resp.ms + "ms） " + resp.probe,
            true
          );
        } else {
          showStatus(statusTarget, "接続失敗: " + (resp.error || "不明なエラー"), false);
        }
      }
    );
    });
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
    var model=document.getElementById("llmModel").value.trim();
    if (!baseUrl || !apiKey) {
      showStatus(statusTarget, "Base URL と APIキーを入力してください。", false);
      return;
    }
    var probe=statusTarget.currentProbe={};
    BoothEndpointAccess.requestFor(baseUrl,chrome,function(allowed){
    if(statusTarget.currentProbe!==probe)return;
    if(!allowed){showStatus(statusTarget,"接続先が許可されていません。",false);return;}
    showStatus(statusTarget, "接続テスト中…", true);
    chrome.runtime.sendMessage(
      { type: "testChat", model:model, baseUrl: baseUrl, apiKey: apiKey, keyOrigin:savedOrigins.llm },
      function (resp) {
        if(statusTarget.currentProbe!==probe)return;
        if (!resp) {
          showStatus(statusTarget, "応答がありませんでした。", false);
          return;
        }
        if (resp.ok) {
          showStatus(
            statusTarget,
            (model ? "指定モデル「"+model+"」"+(resp.listed?"は一覧にあります。":"は取得した一覧にありません。") : "モデル名が未入力です。") +
            "判定は未確認です。取得した一覧（先頭20件） " + (resp.models.join(", ") || "空"),
            !!model && resp.listed
          );
        } else {
          showStatus(statusTarget, "一覧を確認できません。判定の可否は不明です（" + (resp.error || "不明なエラー") + "）", false);
        }
      }
    );
    });
  });

  // Blocked shops and manual display state (local only; not preference votes).
  // The blocked-shops list is rendered from storage; each row's 削除
  // button unblocks that shop. Labels record per-item manual display actions
  // (manual / manual-restore / shop-block); export downloads them as
  // JSON, clear deletes them (after a confirm).
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function renderBlockedShops(blockedKeys, legacy) {
    var keys=Object.keys(blockedKeys || {}).sort(), names=Object.keys(legacy || {}).sort();
    if (!keys.length && !names.length) {blockedShopsEl.textContent="ブロック中のショップはありません。";return;}
    var active=keys.map(function(key){
      return '<div class="blocked-row"><span>'+escHtml((blockedKeys[key]||{}).name||key)+' ('+escHtml(key)+')</span> <button data-key="'+escHtml(key)+'" data-act="unblock">削除</button></div>';
    });
    var inactive=names.map(function(name){
      return '<div class="blocked-row"><span>'+escHtml(name)+'（旧表示名・未適用）</span> <button data-shop="'+escHtml(name)+'" data-act="unblock">削除</button></div>';
    });
    blockedShopsEl.innerHTML=active.join("")+(names.length?'<p>同じ名前の別のショップを間違えて登録しないよう、旧表示名のリストは使っていません。商品カードから対象のショップを確認して、登録し直してください。</p>':"")+inactive.join("");
    blockedShopsEl.querySelectorAll("[data-act]").forEach(function(btn){
      btn.addEventListener("click",function(){
        var key=btn.getAttribute("data-key"),name=btn.getAttribute("data-shop");
        var msg={type:"manualAction",action:"unblock"};
        if(key)msg.shopKey=key;else msg.shop=name;
        chrome.runtime.sendMessage(msg,function(resp){
          if(!resp||!resp.ok)return showStatus(statusLabelsEl,"ブロック解除に失敗しました。",false);
          loadManualData();showStatus(statusLabelsEl,"登録を削除しました。",true);
        });
      });
    });
  }

  function renderLabelStats(labels) {
    var ids = Object.keys(labels || {});
    if (!ids.length) {
      labelStatsEl.textContent = "ラベルはまだありません。カードの「隠す」や「戻す」を使うとここにたまります。";
      return;
    }
    var hidden = 0, shown = 0;
    var bySource = {};
    ids.forEach(function (id) {
      var lb = labels[id];
      if (lb.verdict === "hidden") hidden++; else shown++;
      bySource[lb.source] = (bySource[lb.source] || 0) + 1;
    });
    labelStatsEl.textContent = "ラベル " + ids.length + "件（非表示 " + hidden + "件・表示 " + shown + "件）。内訳：" +
      Object.keys(bySource).sort().map(function (s) { return s + " " + bySource[s] + "件"; }).join("、") + "。";
  }

  function buildLabelsExport(labels, blocked, blockedKeys) {
    return JSON.stringify({
      generated_at: new Date().toISOString(),
      version: "mirusig-blocklist-v1",
      blockedShops: Object.keys(blocked || {}).sort(), // legacy names, not active
      blockedShopKeys: Object.keys(blockedKeys || {}).sort().map(function(key){return {key:key,name:(blockedKeys[key]||{}).name||key,ts:(blockedKeys[key]||{}).ts};}),
      labels: Object.keys(labels || {}).sort().map(function (id) {
        var lb = labels[id];
        return { itemId: id, verdict: lb.verdict, source: lb.source, ts: lb.ts };
      }),
    }, null, 2);
  }

  var preferencePreviewEl=document.getElementById("preferencePreview");
  var preferenceStatusEl=document.getElementById("statusPreferences");
  var preferenceFileEl=document.getElementById("importPreferencesFile");
  var importPreferencesBtn=document.getElementById("importPreferences");
  var selectedPreferenceFile=null, fileGeneration=0, importBusy=false;
  function renderPreferenceStats(votes){
    var counts={show:0,hidden:0,borderline:0};
    Object.values(votes||{}).forEach(function(v){
      if(v&&v.source==="explicit-preference"&&Object.prototype.hasOwnProperty.call(counts,v.choice))counts[v.choice]++;
    });
    document.getElementById("preferenceStats").textContent="投票 "+(counts.show+counts.hidden)+"件（あり "+counts.show+"・なし "+counts.hidden+"）"+(counts.borderline?"／旧迷う "+counts.borderline+"件（無投票扱い）":"");
  }
  document.getElementById("exportPreferences").addEventListener("click",function(){
    chrome.storage.local.get({preferenceVotes:{}},function(l){
      try{
        var doc=BoothPreferenceIO.exportFile(l.preferenceVotes);
        if(!doc.votes.length){showStatus(preferenceStatusEl,"まだ好みの投票がありません。",false);return;}
        var json=JSON.stringify(doc);
        if(new TextEncoder().encode(json).length>BoothPreferenceIO.MAX_FILE_BYTES)throw Error("file size");
        var url=URL.createObjectURL(new Blob([json],{type:"application/json"})),a=document.createElement("a");
        a.href=url;a.download="booth-preference-v1.json";a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);
        showStatus(preferenceStatusEl,"好みの投票 "+doc.votes.length+"件を書き出しました。",true);
      }catch{showStatus(preferenceStatusEl,"好みの投票を書き出せません。件数・形式を確認してください。",false);}
    });
  });
  preferenceFileEl.addEventListener("change",async function(){
    var gen=++fileGeneration;
    selectedPreferenceFile=null;importPreferencesBtn.disabled=true;preferencePreviewEl.textContent="";
    try{
      var f=preferenceFileEl.files[0];if(!f)return;
      if(f.size>BoothPreferenceIO.MAX_FILE_BYTES)throw Error("size");
      var normalized=BoothPreferenceIO.normalizeFile(JSON.parse(await f.text()));
      if(gen!==fileGeneration)return;
      selectedPreferenceFile={version:"preference-v1",votes:normalized.votes};
      preferencePreviewEl.textContent="取り込み候補 "+normalized.votes.length+"件（ファイル内の重複 "+normalized.duplicates+"件）。新しいほうの日時の票を保存します。";
      importPreferencesBtn.disabled=importBusy;
    }catch{if(gen===fileGeneration)showStatus(preferenceStatusEl,"preference-v1 形式のJSONを選んでください。形式・日時・件数を確認してください。",false);}
  });
  importPreferencesBtn.addEventListener("click",function(){
    if(importBusy||!selectedPreferenceFile)return;
    var doc=selectedPreferenceFile, gen=fileGeneration;
    importBusy=true;importPreferencesBtn.disabled=true;
    chrome.runtime.sendMessage({type:"manualAction",action:"importPreferences",document:doc},function(resp){
      importBusy=false;
      if(!resp||!resp.ok){
        showStatus(preferenceStatusEl,"取り込みに失敗しました。すでにある票は変更されていません。",false);
        importPreferencesBtn.disabled=!selectedPreferenceFile;return;
      }
      if(gen===fileGeneration){selectedPreferenceFile=null;preferenceFileEl.value="";preferencePreviewEl.textContent="";}
      importPreferencesBtn.disabled=!selectedPreferenceFile;
      showStatus(preferenceStatusEl,"新規・更新 "+resp.changed+"件、変更なし "+resp.unchanged+"件、同じ日時の票の食い違い "+resp.conflicts+"件。学習はまだしていません。",true);
      loadManualData();
    });
  });

  var blockFileEl=document.getElementById("importBlocklistFile");
  var blockPreview=document.getElementById("blocklistPreview"),blockStatus=document.getElementById("statusBlocklist");
  var blockImport=document.getElementById("importBlocklist"),blockDoc=null,blockGeneration=0,blockBusy=false;
  document.getElementById("exportBlocklist").addEventListener("click",function(){
    chrome.storage.local.get({blockedShopKeys:{}},function(l){
      try{
        var doc=BoothPreferenceIO.exportBlocklist(l.blockedShopKeys);
        var url=URL.createObjectURL(new Blob([JSON.stringify(doc)],{type:"application/json"})),a=document.createElement("a");
        a.href=url;a.download="mirusig-blocklist-v1.json";a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);
        showStatus(blockStatus,"非表示ショップ "+doc.blockedShopKeys.length+"件を書き出しました。",true);
      }catch{showStatus(blockStatus,"ショップ一覧を書き出せません。",false);}
    });
  });
  blockFileEl.addEventListener("change",async function(){
    var gen=++blockGeneration;
    blockDoc=null;blockImport.disabled=true;blockPreview.textContent="";
    try{
      var f=blockFileEl.files[0];if(!f)return;
      if(f.size>BoothPreferenceIO.MAX_FILE_BYTES)throw Error("size");
      var doc=JSON.parse(await f.text()),result=BoothPreferenceIO.normalizeBlocklist(doc);
      if(gen!==blockGeneration)return;
      blockDoc=doc;
      blockPreview.textContent="取り込み候補 "+result.entries.length+"件（重複 "+result.duplicates+"件、旧表示名 "+result.legacyIgnored+"件は無視）。既存の設定は維持します。";
      blockImport.disabled=blockBusy;
    }catch{if(gen===blockGeneration)showStatus(blockStatus,"対応するショップ一覧JSONを選んでください。形式・件数を確認してください。",false);}
  });
  blockImport.addEventListener("click",function(){
    if(blockBusy||!blockDoc)return;
    var gen=blockGeneration,doc=blockDoc;
    blockBusy=true;blockImport.disabled=true;
    chrome.runtime.sendMessage({type:"manualAction",action:"importBlocklist",document:doc},function(resp){
      blockBusy=false;
      if(!resp||!resp.ok){showStatus(blockStatus,"取り込みに失敗しました。設定を変更できませんでした。",false);blockImport.disabled=!blockDoc;return;}
      if(gen===blockGeneration){blockDoc=null;blockFileEl.value="";blockPreview.textContent="";}
      blockImport.disabled=!blockDoc;
      showStatus(blockStatus,"新規 "+resp.added+"件、既存維持 "+resp.existing+"件。",true);
      loadManualData();
    });
  });

  function loadManualData() {
    chrome.storage.local.get({ blockedShops: {}, blockedShopKeys: {}, manualLabels: {}, preferenceVotes: {} }, function (l) {
      renderPreferenceStats(l.preferenceVotes);
      renderBlockedShops(l.blockedShopKeys || {}, l.blockedShops || {});
      renderLabelStats(l.manualLabels || {});
    });
  }

  document.getElementById("exportLabels").addEventListener("click", function () {
    chrome.storage.local.get({ blockedShops: {}, blockedShopKeys: {}, manualLabels: {} }, function (l) {
      var json = buildLabelsExport(l.manualLabels || {}, l.blockedShops || {}, l.blockedShopKeys || {});
      var blob = new Blob([json], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "booth-labels.json";
      a.click();
      if (URL.revokeObjectURL) URL.revokeObjectURL(url);
      showStatus(statusLabelsEl, "ラベルをJSONで書き出しました。", true);
    });
  });

  document.getElementById("clearLabels").addEventListener("click", function () {
    if (!window.confirm("ラベルをすべて削除します。よろしいですか？")) return;
    chrome.runtime.sendMessage({ type: "manualAction", action: "clearLabels" }, function (resp) {
      if (!resp || !resp.ok) return showStatus(statusLabelsEl, "ラベル削除に失敗しました。", false);
      loadManualData();
      showStatus(statusLabelsEl, "ラベルをすべて削除しました。", true);
    });
  });

  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === "local" && (changes.manualLabels || changes.blockedShops || changes.blockedShopKeys || changes.preferenceVotes)) loadManualData();
  });
  load();
  loadManualData();
})();

(function(){
  const P=BoothFilterProfile,host=document.getElementById("mirusig-profile-options");if(!host)return;
  const read=()=>new Promise((res,rej)=>chrome.storage.local.get({[P.KEY]:null},l=>chrome.runtime.lastError?rej(Error("設定を読み出せませんでした。")):res(P.cleanStore(l[P.KEY]))));
  let chain=Promise.resolve();
  function mutate(change){
    const task=chain.then(async()=>{const next=change(await read());await new Promise((res,rej)=>chrome.storage.local.set({[P.KEY]:next},()=>chrome.runtime.lastError?rej(Error("保存に失敗しました。")):res()));return next;});
    chain=task.catch(()=>{});return task;
  }
  function base(){const rules={};for(const k of ["r1","r2","r3","r4","r5","r6","r7"])rules[k]=document.getElementById("rule-"+k).checked;return P.validate({schema:P.SCHEMA,name:"自分用",rules,r6Threshold:Number(document.getElementById("r6Threshold").value),borderlineBehavior:document.getElementById("borderlineBehavior").value});}
  function reviewImport(raw,next,old){
    const changes=[], defaults=[];
    function compare(label,provided,value,previous){
      if(!provided)defaults.push(label+"＝"+value);
      if(old && value!==previous)changes.push(label+"　"+previous+" → "+value);
    }
    const flag=v=>v?"有効":"無効";
    for(const key of Object.keys(next.rules)){
      compare(key.toUpperCase(),Object.hasOwn(raw.rules||{},key),flag(next.rules[key]),flag(old?.rules[key]));
    }
    compare("同じショップの件数",Object.hasOwn(raw,"r6Threshold"),next.r6Threshold,old?.r6Threshold);
    const behavior=v=>v==="hide"?"隠す":"表示";
    compare("ルールの要確認",Object.hasOwn(raw,"borderlineBehavior"),behavior(next.borderlineBehavior),behavior(old?.borderlineBehavior));
    const lists={includeCategories:"対象カテゴリ",excludeCategories:"除外カテゴリ",includeKeywords:"検索語",excludeKeywords:"除外語"};
    for(const [key,label] of Object.entries(lists)){
      const previous=old?.[key]||[],values=next[key];
      if(!Object.hasOwn(raw,key))defaults.push(label+"＝指定なし");
      const removed=previous.filter(x=>!values.includes(x)),added=values.filter(x=>!previous.includes(x));
      if(old && (removed.length||added.length))changes.push(label+"　"+previous.length+"件 → "+values.length+"件（追加"+added.length+"・削除"+removed.length+"）");
    }
    if(!old && !defaults.length)return true;
    const lines=[old?"「"+next.name+"」を上書きして切り替えますか？":"「"+next.name+"」を保存して切り替えますか？"];
    if(old)lines.push(...(changes.length?changes:["条件の変更はありません。"]));
    if(defaults.length)lines.push("省略された項目には次の初期値が入ります。",defaults.join("、"));
    return window.confirm(lines.join("\n"));
  }
  const ui=BoothFilterProfileUI.mount(host,{read,mutate,base,reviewImport});
  const promptButton=document.getElementById("copyPreferencePrompt"),promptText=document.getElementById("preferenceAiPrompt"),promptStatus=document.getElementById("statusPreferencePrompt");
  if(promptButton&&promptText&&promptStatus)promptButton.addEventListener("click",async()=>{
    promptButton.disabled=true;promptStatus.textContent="";
    try{
      const current=await read(),doc=P.active(current)||base();
      promptText.value=P.preferencePrompt(doc);promptText.hidden=false;
      try{await navigator.clipboard.writeText(promptText.value);promptStatus.textContent="依頼文をコピーしました。書き出した投票JSONと一緒にAIへ渡してください。";}
      catch(_){promptText.focus();promptText.select();promptStatus.textContent="選択された依頼文をコピーし、書き出した投票JSONと一緒にAIへ渡してください。";}
    }catch(e){promptText.value="";promptText.hidden=true;promptStatus.textContent=e.message||"依頼文を作れませんでした。";}
    finally{promptButton.disabled=false;}
  });
  chrome.storage.onChanged?.addListener((changes,area)=>{if(area==="local"&&changes[P.KEY])ui.refresh(changes[P.KEY].newValue);});
})();
