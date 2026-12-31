// BOOTH AISLOPフィルター — background service worker (v0.2)
// Owns all model calls (keeps API keys out of the page) and caches verdicts
// in chrome.storage.local (24h default, per item id + backend + model +
// cache version).
//
// Adapters share one interface:
//   judge(items, cfg) -> Promise<[{id, verdict, confidence, reason}]>
// verdicts use the extension vocabulary: "hidden" | "borderline" | "show".
//
//   jev: optional hosted System One model.
//   laya: optional compatible local System One model.
//   chat: optional OpenAI-compatible API.
if(typeof importScripts==="function"&&typeof BoothPreferenceIO==="undefined")importScripts("preference-io.js");
if(typeof importScripts==="function"&&typeof BoothEndpointAccess==="undefined")importScripts("endpoint-access.js");
if(typeof importScripts==="function"&&typeof BoothVault==="undefined")importScripts("credential-vault.js");
(function () {
  "use strict";

  // Jev / System One question wording. Changing this requires a cache version bump.
  var JEV_OPTIONS = ["hide", "borderline", "show"];
  var JEV_INSTRUCTIONS =
    "このBOOTHの3Dモデル商品は、量産型の低品質商品（AISLOP）か？" +
    "hide: 明確な量産パターンがある（番号以外同一タイトルでの連番シリーズ、" +
    "Vol.などの連番と48種・144PNG・96枚のような大量点数の組み合わせ、" +
    "キーワードを羅列しただけのタイトル、30点以上の大量点数パック）。" +
    "borderline: 疑わしいが確証がない（同じショップの連投で書式が完全一致、" +
    "タイトルがキーワード詰め込み気味）。" +
    "show: 普通の商品。題材がバラバラな複数出品や、目的のはっきりした素材集はshow。";
  var JEV_CRITERIA = {
    hide: "clear mass-production pattern: numbered series with identical titles except a number, serial volume plus bulk counts, keyword-stuffed title, or a bulk point pack",
    borderline: "suspicious but not certain: uniform template burst from one shop, or a title that looks keyword-stuffed",
    show: "a normal product: varied subjects, a clear purpose, or a legitimate material/texture pack",
  };

  var SYSTEM_PROMPT =
    "あなたはBOOTHの3Dモデル新着に紛れ込む「AISLOP」（量産型の低品質AI生成・テンプレート生成商品）を見分ける判定者です。" +
    "タイトル・ショップ名・価格・カテゴリだけから判定してください。" +
    "非表示（hide）にするのは、明確な量産パターンだけです：タイトルが番号以外同一の連番シリーズ、Vol.などの連番と「48種／144PNG／96枚」のような大量点数の組み合わせ、タグを羅列しただけのキーワード詰め込みタイトル、30点以上の大量点数パック。" +
    "ショップが複数投稿しているだけ、タイトルが長いだけ、テクスチャ・素材集であるだけでは非表示にしないでください。迷ったら show にしてください。" +
    "出力はJSON配列のみ：[{\"id\": \"商品ID\", \"verdict\": \"hide\"|\"borderline\"|\"show\", \"reason\": \"短い日本語の理由\"}]。他の文章は書かないでください。";

  var BATCH_SIZE = 30;
  // Cache version (v0.2.1): bump this whenever the judging questions,
  // criteria, or response parsing change, so old entries cannot be reused
  // after the logic that produced them changed. The version is part of
  // the cache key; pruneCache drops entries written under any other
  // version. (v0.1/v0.2 wrote unversioned keys, which never match.)
  var CACHE_VERSION = "v4";
  // Default cache TTL: 24 hours (v0.2.1, was 7 days). BOOTH new arrivals
  // turn over fast — two snapshots an hour apart shared only 11 of 60
  // items — so a week-old verdict is unlikely to be reused and may be
  // stale if the seller edited the listing. 24h still covers same-day
  // revisits. Adjustable in settings (6h / 24h / 72h / 7d).
  var DEFAULT_CACHE_TTL_HOURS = 24;
  var CALL_TIMEOUT_MS = 60000;
  var MAX_ATTEMPTS = 4;
  var BACKOFF_BASE_MS = 2000; // attempt n waits 2s * n (2s, 4s, 6s)

  function storageGet(keys) {
    return new Promise(function (resolve) {
      chrome.storage.local.get(keys, resolve);
    });
  }

  function storageSet(obj) {
    return new Promise(function (resolve) {
      chrome.storage.local.set(obj, resolve);
    });
  }

  var credentialVault=null;
  function credentials(){
    if(!credentialVault)credentialVault=BoothVault.create(chrome,crypto);
    return credentialVault;
  }
  // Bind the settings and credential update to one worker-owned operation.
  // If interrupted mid-save, the durable pending marker blocks model traffic
  // until the user successfully saves again; rules and votes remain usable.
  var credentialQueue=Promise.resolve();
  function readCredentials(){
    return storageGet({credentialUpdatePending:false}).then(function(l){
      return l.credentialUpdatePending?{jevApiKey:"",llmApiKey:"",preferenceToken:""}:credentials().read();
    });
  }
  function credentialStatus(){
    return storageGet({credentialUpdatePending:false}).then(function(l){
      return l.credentialUpdatePending?{ok:false,error:true,jev:false,chat:false,personal:false}:credentials().status();
    });
  }
  function saveCredentials(msg){
    var task=credentialQueue.then(async function(){
      if(!msg.config)return credentials().save(msg.credentials,msg.reset===true);
      cacheEpoch++;
      await cacheWrite({credentialUpdatePending:true});
      var result=await credentials().save(msg.credentials,msg.reset===true);
      await new Promise(function(resolve,reject){
        chrome.storage.sync.set(msg.config,function(){
          if(chrome.runtime.lastError)reject(new Error("Configuration save failure"));else resolve();
        });
      });
      await cacheWrite({credentialUpdatePending:false,credentialStatusRevision:String(Date.now())+"-"+String(Math.random())});
      return result;
    });
    credentialQueue=task.catch(function(){});
    return task;
  }
  function trustedOptions(sender){
    return !!(sender&&chrome.runtime.getURL&&sender.url===chrome.runtime.getURL("options.html"));
  }

  // One service worker owns every manual decision. Queue read/modify/write
  // against current storage, never a tab's page-load snapshot.
  var manualQueue = Promise.resolve();
  function manualAction(msg) {
    var run = manualQueue.then(function () {
      return new Promise(function (resolve, reject) {
        chrome.storage.local.get({ userShown: [], manualOverrides: null, manualLabels: {}, blockedShops: {}, blockedShopKeys: {}, preferenceVotes: {} }, function (l) {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          // Canonical latest explicit state; legacy arrays/labels are migration inputs only.
          var overrides = Object.assign(Object.create(null), l.manualOverrides || {});
          if (!l.manualOverrides) {
            (l.userShown || []).forEach(function (id) { overrides[id] = {kind:"manual-show",ts:(l.manualLabels && l.manualLabels[id] || {}).ts || 0}; });
            Object.keys(l.manualLabels || {}).forEach(function (id) {
              var lb=l.manualLabels[id];
              if(lb && lb.source==="manual" && lb.verdict==="hidden") overrides[id]={kind:"manual-hide",ts:lb.ts||0};
            });
          }
          var labels = Object.assign(Object.create(null), l.manualLabels || {});
          var shops = Object.assign(Object.create(null), l.blockedShops || {});
          var shopKeys = Object.assign(Object.create(null), l.blockedShopKeys || {});
          var votes = Object.assign(Object.create(null), l.preferenceVotes || {});
          var ts = Date.now(), outcome={ok:true};
          function put(id, verdict, source) { labels[id] = { verdict: verdict, source: source, ts: ts }; }
          function validId(id) { return typeof id === "string" && /^\d+$/.test(id); }
          // Same canonical hostname grammar as shop-policy.js; no display-name fallback.
          function validShopKey(key) { return typeof key === "string" && /^(?!www\.)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.booth\.pm$/.test(key); }
          try {
            if (msg.action === "hide" && validId(msg.id)) {
              overrides[msg.id] = {kind:"manual-hide",ts:ts};
              put(msg.id, "hidden", "manual");
            } else if (msg.action === "restore" && validId(msg.id)) {
              overrides[msg.id] = {kind:"manual-show",ts:ts,shopKey:validShopKey(msg.shopKey)?msg.shopKey:""};
              put(msg.id, "show", "manual-restore");
            } else if (msg.action === "block" && validShopKey(msg.shopKey) && Array.isArray(msg.ids)) {
              shopKeys[msg.shopKey] = {name:String(msg.shopName || msg.shopKey).slice(0,300),ts:ts};
              // Revoke old restored exceptions even if the product is on
              // another page. Only currently visible candidates get labels.
              Object.keys(overrides).forEach(function(id){
                var o=overrides[id];
                if(o.kind==="manual-show" && o.shopKey===msg.shopKey) delete overrides[id];
              });
              msg.ids.forEach(function (id) {
                if(!validId(id))return;
                var o=overrides[id];
                if(o && o.kind==="manual-hide")return;
                if(o && o.kind==="manual-show")delete overrides[id];
                put(id, "hidden", "shop-block");
              });
            } else if (msg.action === "unblock" && validShopKey(msg.shopKey)) {
              delete shopKeys[msg.shopKey];
            } else if (msg.action === "unblock" && typeof msg.shop === "string") {
              delete shops[msg.shop]; // legacy entry removal; never promotes a name
            } else if (msg.action === "vote" && msg.item && validId(msg.item.id) && ["show", "hidden", "borderline"].indexOf(msg.choice) !== -1) {
              var item = msg.item;
              var snapshot = { id: item.id };
              ["title", "shop", "shopKey", "price", "category"].forEach(function (key) { snapshot[key] = String(item[key] || "").slice(0, 1000); });
              ["pageShopCount", "pageSameTitleCount"].forEach(function (key) { snapshot[key] = Number.isFinite(item[key]) ? item[key] : null; });
              if (!snapshot.title || !snapshot.shop) return reject(new Error("Incomplete item"));
              votes[item.id] = { choice: msg.choice, item: snapshot, ts: ts, source: "explicit-preference" };
            } else if (msg.action === "importPreferences") {
              // Same manualQueue as direct vote. Validate the entire file first.
              var imported=BoothPreferenceIO.normalizeFile(msg.document,ts);
              var merged=BoothPreferenceIO.merge(votes,imported);
              votes=merged.votes;
              outcome={ok:true,changed:merged.changed,unchanged:merged.unchanged,conflicts:merged.conflicts,duplicates:merged.duplicates};
            } else if (msg.action === "clearShown") {
              Object.keys(overrides).forEach(function(id){if(overrides[id].kind==="manual-show")delete overrides[id];});
            } else if (msg.action === "clearLabels") {
              labels = Object.create(null);
              Object.keys(overrides).forEach(function(id){if(overrides[id].kind==="manual-hide")delete overrides[id];});
            } else {
              return reject(new Error("Invalid manual action"));
            }
            var next = { userShown: Object.keys(overrides).filter(function(id){return overrides[id].kind==="manual-show";}), manualOverrides:overrides, manualLabels: labels, blockedShops: shops, blockedShopKeys: shopKeys, preferenceVotes: votes };
            chrome.storage.local.set(next, function () {
              if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
              resolve(outcome);
            });
          } catch (err) { reject(err); }
        });
      });
    });
    // A failed write must not block the next independent action.
    manualQueue = run.catch(function () {});
    return run;
  }

  // Only a deliberate button press sends explicit votes to the local trainer.
  // No model verdict, manual restore, shop block, or remote endpoint is included.
  function preferenceRequest(statusOnly) {
    return Promise.all([storageGet({ preferenceVotes: {}, activatedPreferenceModel: "" }),readCredentials()]).then(function (parts) {
      var local=Object.assign({},parts[0],parts[1]);
      if (!local.preferenceToken) return { ok: false, error: "個人フィルターの準備が必要です。投票は保存されています。" };
      var votes = Object.values(local.preferenceVotes || {}).filter(function (v) { return v && v.source === "explicit-preference"; });
      if (!statusOnly && !votes.length) return { ok: false, error: "まず商品に投票してください" };
      var target = "http://127.0.0.1:8765/preferences/" + (statusOnly ? "status" : "train");
      var opts = { method: statusOnly ? "GET" : "POST", headers: { "Authorization": "Bearer " + local.preferenceToken, "Content-Type": "application/json" } };
      if (!statusOnly) opts.body = JSON.stringify({ votes: votes });
      return fetchWithTimeout(target, opts, 8000).then(function (res) { return res.json().then(function (reply) {
        if (!res.ok || !reply.ok) return { ok: false, error: reply.error || "個人フィルターの更新を受け付けられませんでした" };
        if (reply.state === "active" && /^booth-personal-[a-f0-9]{12}$/.test(reply.model || "") && reply.model !== local.activatedPreferenceModel) {
          return new Promise(function (resolve) {
            chrome.storage.sync.set({ backend: "laya", layaModel: reply.model, layaBaseUrl: "http://127.0.0.1:8000/v1", mode: "personal" }, function () {
              if (chrome.runtime.lastError) return resolve({ ok:false, error:"更新済みモデルへの切替に失敗しました" });
              storageSet({ activatedPreferenceModel: reply.model }).then(function () { resolve(reply); });
            });
          });
        }
        return reply;
      }); }).catch(function () { return { ok: false, error: "PC側の個人フィルター更新ツールを起動し、接続キーを確認してください。投票は保存されています。" }; });
    });
  }

  function judgePersonalBatch(items, cfg) {
    return fetchWithTimeout("http://127.0.0.1:8765/preferences/judge", {
      method: "POST", headers: { "Authorization":"Bearer " + cfg.apiKey, "Content-Type":"application/json" },
      body: JSON.stringify({items:items, model:cfg.model})
    }, 60000).then(function (res) { return res.json().then(function (r) {
      if (!res.ok || !r.ok || !Array.isArray(r.verdicts)) return { verdicts: [], errors:[res.status===401||res.status===403?"Laya HTTP "+res.status:"個人Layaを利用できません"] };
      var allowed = new Set(items.map(function (i) { return String(i.id); }));
      return { verdicts:r.verdicts.filter(function (v) { return allowed.has(String(v.id)) && ["show","hidden","borderline"].indexOf(v.verdict)!==-1; }), errors:[] };
    }); }).catch(function () {return {verdicts:[], errors:["個人Layaに接続できません"]};});
  }

  function judgePersonal(items, cfg) {
    var verdicts = [], errors = [], chain = Promise.resolve();
    for (var i = 0; i < items.length; i += BATCH_SIZE) {
      (function (batch) { chain = chain.then(function () { return judgePersonalBatch(batch, cfg); }).then(function (r) {
        verdicts.push.apply(verdicts, r.verdicts || []); errors.push.apply(errors, r.errors || []);
      }); })(items.slice(i, i+BATCH_SIZE));
    }
    return chain.then(function () { return {verdicts:verdicts, errors:errors}; });
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function fetchWithTimeout(url, options, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms || 30000);
    options.signal = controller.signal;
    // Never forward product data or tokens through an unexpected redirect.
    options.redirect = "error";
    return fetch(url, options).finally(function () { clearTimeout(timer); });
  }

  function digitless(title) {
    return (title || "").replace(/\d+/g, "#");
  }

  // Page context for one item, in the exact wording of the verified test
  // (judge_jev.py). content.js attaches pageShopCount / pageSameTitleCount
  // computed from the whole page; the batch-local counts are only a fallback
  // (a batch is a slice of the page, so its own counts would be wrong).
  function pageContextText(item, fallbackCounts) {
    var shopN = typeof item.pageShopCount === "number"
      ? item.pageShopCount
      : (fallbackCounts.shop[item.shop] || 0);
    var sameN = typeof item.pageSameTitleCount === "number"
      ? item.pageSameTitleCount
      : ((fallbackCounts.digitless[item.shop] || {})[digitless(item.title)] || 0);
    var ctx = "このショップはこのページに" + shopN + "件出品している。";
    if (sameN >= 2) {
      ctx += "同じショップの他の商品とタイトルが番号以外同一のものが" + sameN + "件ある。";
    }
    return ctx;
  }

  function batchCounts(items) {
    var shop = Object.create(null);
    var digitlessCounts = Object.create(null);
    items.forEach(function (it) {
      shop[it.shop] = (shop[it.shop] || 0) + 1;
      digitlessCounts[it.shop] = digitlessCounts[it.shop] || Object.create(null);
      var d = digitless(it.title);
      digitlessCounts[it.shop][d] = (digitlessCounts[it.shop][d] || 0) + 1;
    });
    return { shop: shop, digitless: digitlessCounts };
  }

  // One shared state (an item list) + one Choice question per item, exactly
  // the batching envelope verified by batch_smoke.py (10 questions in one
  // call, 450ms, verdicts identical to single calls).
  // variant 0: options + criteria (primary request shape);
  // variant 1: criteria-only (fallback if the server 400s on variant 0,
  // the shape Laya accepted in the original test).
  function buildSystemOneBody(items, model, variant) {
    var counts = batchCounts(items);
    var lines = items.map(function (it, i) {
      return "Item " + (i + 1) + ": タイトル「" + it.title + "」 ショップ「" + it.shop +
        "」 価格 " + it.price + " カテゴリ " + it.category + "。" +
        pageContextText(it, counts);
    });
    var questions = {};
    items.forEach(function (it, i) {
      var q = {
        type: "choice",
        instructions: "Item " + (i + 1) + " について判定せよ。" + JEV_INSTRUCTIONS,
        criteria: JEV_CRITERIA,
      };
      if (variant === 0) q.options = JEV_OPTIONS.slice();
      questions["item_" + (i + 1)] = q;
    });
    return { model: model, state: lines.join("\n"), questions: questions };
  }

  // Parse one System One answer object: {choice, probabilities, confidence}.
  // Mirrors judge_jev.py's parse_answer (choice/value/answer, probabilities
  // /probs/distribution, confidence falling back to probs[choice]).
  function parseSystemOneAnswer(ans) {
    if (typeof ans === "string") {
      return JEV_OPTIONS.indexOf(ans) !== -1
        ? { choice: ans, probabilities: {}, confidence: null }
        : null;
    }
    if (!ans || typeof ans !== "object") return null;
    var choice = ans.choice || ans.value || ans.answer;
    if (JEV_OPTIONS.indexOf(choice) === -1) return null;
    var probs = ans.probabilities || ans.probs || ans.distribution || {};
    var conf = ans.confidence;
    if (typeof conf !== "number" && probs && typeof probs[choice] === "number") {
      conf = probs[choice];
    }
    return {
      choice: choice,
      probabilities: probs,
      confidence: typeof conf === "number" ? conf : null,
    };
  }

  function callSystemOneOnce(baseUrl, apiKey, model, items, variant) {
    var url = baseUrl.replace(/\/+$/, "") + "/systemone";
    return fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify(buildSystemOneBody(items, model, variant)),
      },
      CALL_TIMEOUT_MS
    ).then(function (res) {
      if (!res.ok) {
        var err=new Error("SystemOne HTTP "+res.status);
        err.status=res.status;
        throw err;
      }
      return res.json();
    });
  }

  // One batch with retries: up to MAX_ATTEMPTS, 2s/4s/6s backoff. Retries
  // cover dropped connections (the failure mode seen in the verification:
  // "Remote end closed connection", no HTTP code). A 400 on variant 0 falls
  // back to the criteria-only shape within the same attempt; a 400 on
  // variant 1, or any other 4xx, is not retried (it will not fix itself).
  function callOnceWithShapeFallback(baseUrl, apiKey, model, items) {
    return callSystemOneOnce(baseUrl, apiKey, model, items, 0).catch(function (err) {
      if (err && err.status === 400) {
        return callSystemOneOnce(baseUrl, apiKey, model, items, 1);
      }
      throw err;
    });
  }

  function callSystemOneBatch(baseUrl, apiKey, model, items) {
    var attempts = 0;
    function run(attempt) {
      attempts = attempt;
      return callOnceWithShapeFallback(baseUrl, apiKey, model, items)
        .catch(function (err) {
          var retryable = !err.status || err.status >= 500;
          if (retryable && attempt < MAX_ATTEMPTS) {
            return sleep(BACKOFF_BASE_MS * attempt).then(function () {
              return run(attempt + 1);
            });
          }
          err.attempts = attempt;
          throw err;
        });
    }
    return run(1).then(function (resp) {
      return { resp: resp, attempts: attempts };
    });
  }

  function systemOneVerdicts(items, resp, label) {
    var answers = (resp && resp.answers) || {};
    return items.map(function (it, i) {
      var parsed = parseSystemOneAnswer(answers["item_" + (i + 1)]);
      if (!parsed) {
        return { id: String(it.id), verdict: "show", confidence: null, reason: label + ": 応答を解釈できませんでした" };
      }
      var verdict = parsed.choice === "hide" ? "hidden" : parsed.choice;
      var conf = parsed.confidence;
      var reason = label + ": " + parsed.choice +
        (typeof conf === "number" ? "（確信度" + conf.toFixed(2) + "）" : "");
      return { id: String(it.id), verdict: verdict, confidence: conf, reason: reason };
    });
  }

  // Adapter: Jev or Laya (same System One shape, different endpoint).
  // Items are judged in sequential batches of BATCH_SIZE; a failed batch is
  // skipped (those items keep their heuristic verdicts) and does not kill
  // the remaining batches. Failed batches are reported in `errors` (v0.2.1:
  // the old code only logged them, so the user never saw a failure).
  function judgeSystemOne(items, cfg) {
    var batches = [];
    for (var i = 0; i < items.length; i += BATCH_SIZE) {
      batches.push(items.slice(i, i + BATCH_SIZE));
    }
    var out = [];
    var errors = [];
    var usage = { input: 0, output: 0 };
    var chain = Promise.resolve();
    batches.forEach(function (batch, bi) {
      chain = chain.then(function () {
        return callSystemOneBatch(cfg.baseUrl, cfg.apiKey, cfg.model, batch)
          .then(function (r) {
            var u = r.resp && r.resp.usage;
            if (u) {
              usage.input += u.input_tokens || 0;
              usage.output += u.output_tokens || 0;
            }
            out.push.apply(out, systemOneVerdicts(batch, r.resp, cfg.label));
          })
          .catch(function (err) {
            console.warn("[booth-slop] " + cfg.label + " batch failed after " +
              (err.attempts || MAX_ATTEMPTS) + " attempts:", err);
            errors.push(cfg.label + " バッチ" + (bi + 1) + "/" + batches.length +
              "が失敗しました（" + (err && err.message ? err.message : err) + "）");
          });
      });
    });
    return chain.then(function () { return { verdicts: out, usage: usage, errors: errors }; });
  }

  // Extract a JSON array from chat-model output, tolerating fences / prose.
  function parseVerdicts(text) {
    if (!text) return [];
    try {
      var parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) { /* fall through to extraction */ }
    var m = text.match(/\[[\s\S]*\]/);
    if (m) {
      try {
        var parsed2 = JSON.parse(m[0]);
        if (Array.isArray(parsed2)) return parsed2;
      } catch (e2) { /* give up */ }
    }
    return [];
  }

  // Adapter: OpenAI-compatible chat completions; chat models report no confidence.
  function buildChatBody(model, items) {
    return {model: model, messages: [
      {role: "system", content: SYSTEM_PROMPT},
      {role: "user", content: JSON.stringify(items.map(function(it) {
        return {id:it.id,title:it.title,shop:it.shop,price:it.price,category:it.category};
      }))},
    ], temperature: 0};
  }
  function callChat(baseUrl, apiKey, model, items) {
    var url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
    return fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify(buildChatBody(model,items)),
      },
      60000
    )
      .then(function (res) {
        if (!res.ok) throw new Error("LLM HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        var text =
          json &&
          json.choices &&
          json.choices[0] &&
          json.choices[0].message &&
          json.choices[0].message.content;
        return parseVerdicts(typeof text === "string" ? text : "");
      });
  }

  function judgeChat(items, cfg) {
    var batches = [];
    for (var i = 0; i < items.length; i += BATCH_SIZE) {
      batches.push(items.slice(i, i + BATCH_SIZE));
    }
    var out = [];
    var errors = [];
    var chain = Promise.resolve();
    batches.forEach(function (batch, bi) {
      chain = chain.then(function () {
        return callChat(cfg.baseUrl, cfg.apiKey, cfg.model, batch)
          .then(function (vs) {
            vs.forEach(function (v) {
              if (!v || !v.id) return;
              var verdict = ["hide", "borderline", "show"].indexOf(v.verdict) !== -1 ? v.verdict : "show";
              out.push({
                id: String(v.id),
                verdict: verdict === "hide" ? "hidden" : verdict,
                confidence: null,
                reason: v.reason ? cfg.label + ": " + v.reason : "",
              });
            });
          })
          .catch(function (err) {
            console.warn("[booth-slop] chat batch failed:", err);
            errors.push(cfg.label + " バッチ" + (bi + 1) + "/" + batches.length +
              "が失敗しました（" + (err && err.message ? err.message : err) + "）");
          });
      });
    });
    // v0.2.1: returns { verdicts, errors } (was a bare verdict array);
    // judgeModel adapts the shape, and the Node harness reads it the same way.
    return chain.then(function () { return { verdicts: out, errors: errors }; });
  }

  // Cache keys are hashes of the exact outbound batch and the effective
  // backend/endpoint/model, with its ID mapping. No credential or raw URL
  // is stored in the key. A partial cache hit re-runs the entire batch:
  // removing hit items would change the shared model input.
  function cacheKey(digest, id) { return CACHE_VERSION + "|" + digest + "|" + encodeURIComponent(String(id)); }
  function batchFingerprint(backend, cfg, items) {
    var target = cfg.kind === "personal" ? "http://127.0.0.1:8765/preferences/judge"
      : cfg.baseUrl.replace(/\/+$/, "") + (cfg.kind === "systemone" ? "/systemone" : "/chat/completions");
    var payload = cfg.kind === "personal" ? {items:items,model:cfg.model}
      : cfg.kind === "systemone" ? [buildSystemOneBody(items,cfg.model,0),buildSystemOneBody(items,cfg.model,1)] : buildChatBody(cfg.model,items);
    var raw = JSON.stringify([CACHE_VERSION,backend,cfg.kind,target,cfg.model,items.map(function(i){return String(i.id);}),payload]);
    return crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw)).then(function(hash){
      return Array.from(new Uint8Array(hash),function(b){return b.toString(16).padStart(2,"0");}).join("");
    });
  }
  function pruneCache(cache, ttlMs) {
    var now=Date.now(),kept={};
    Object.keys(cache||{}).forEach(function(k){
      var e=cache[k];
      if(e&&k.indexOf(CACHE_VERSION+"|")===0&&Number.isFinite(e.ts)&&now-e.ts>=0&&now-e.ts<ttlMs)kept[k]=e;
    });
    return kept;
  }
  // Only the persistence critical section is serial. Concurrent inference
  // remains parallel. Clearing advances the epoch immediately, then queues
  // the durable write; an older completion can neither write nor return data.
  var cacheQueue=Promise.resolve(), cacheEpoch=0, requestOrder=0;
  var inFlightBatches=new Map();
  function cacheTask(fn){
    var p=cacheQueue.then(fn);
    cacheQueue=p.catch(function(){});
    return p;
  }
  function cacheWrite(data){
    return new Promise(function(resolve,reject){
      chrome.storage.local.set(data,function(){
        if(chrome.runtime.lastError)reject(new Error("Cache storage failure"));
        else resolve();
      });
    });
  }
  function clearCache(reason){
    cacheEpoch++;
    var signal={id:String(Date.now())+"-"+String(cacheEpoch)+"-"+String(Math.random()),reason:reason||"explicit"};
    return cacheTask(function(){return cacheWrite({verdictCache:{},verdictCacheRevision:signal}).then(function(){return signal;});});
  }
  function staleModel(){return {verdicts:[],stale:true};}
  var configurationKeys=["backend","jevBaseUrl","jevModel","layaBaseUrl","layaModel","llmBaseUrl","llmModel"];
  var credentialKeys=["credentialStatusRevision"];
  function cacheSettingsChanged(changes,area){
    // Enabled and routing-mode transitions end shared in-flight work without
    // deleting previously committed cache entries.
    if(area==="sync"&&["enabled","mode"].some(function(k){return changes[k]&&changes[k].oldValue!==changes[k].newValue;}))cacheEpoch++;
    var keys=area==="sync"?configurationKeys:area==="local"?credentialKeys:[];
    if(keys.some(function(k){return changes[k]&&changes[k].oldValue!==changes[k].newValue;})){
      clearCache("config").catch(function(){});
    }
  }
  function verdictFromEntry(id,v){
    return {id:String(id),verdict:v.verdict,confidence:typeof v.confidence==="number"?v.confidence:null,reason:v.reason||""};
  }
  // A flight owns the full batch from the latest durable lookup through commit.
  // A second tab joins it only within the same generation and exact digest.
  function judgeBatch(batch,digest,cfg,epoch,ttlMs){
    if(epoch!==cacheEpoch)return Promise.resolve(staleModel());
    var flightKey=String(epoch)+"|"+digest, existing=inFlightBatches.get(flightKey);
    if(existing)return existing.then(function(r){
      // Shared inference uses the same verdicts but must not duplicate usage.
      return Object.assign({},r,{usage:null});
    });
    var started=Date.now(), order=++requestOrder;
    var keys=new Map(batch.map(function(it){return [String(it.id),cacheKey(digest,it.id)];}));
    var flight=cacheTask(function(){
      if(epoch!==cacheEpoch)return null;
      return storageGet({verdictCache:{}}).then(function(local){
        if(epoch!==cacheEpoch)return null;
        return pruneCache(local.verdictCache||{},ttlMs);
      });
    }).then(function(cached){
      if(!cached||epoch!==cacheEpoch)return staleModel();
      if(batch.every(function(it){return !!cached[keys.get(String(it.id))];})){
        return {verdicts:batch.map(function(it){return verdictFromEntry(it.id,cached[keys.get(String(it.id))]);}),errors:[],usage:null};
      }
      var run=cfg.kind==="personal"?judgePersonal(batch,cfg):cfg.kind==="systemone"?judgeSystemOne(batch,cfg):judgeChat(batch,cfg);
      return run.then(function(r){
        if(epoch!==cacheEpoch)return staleModel();
        var entries={},returned=new Set();
        (r.verdicts||[]).forEach(function(v){
          var id=String(v.id),key=keys.get(id);
          if(!key||returned.has(id)||["hidden","borderline","show"].indexOf(v.verdict)===-1)return;
          returned.add(id);
          var result=verdictFromEntry(id,v);
          entries[key]={verdict:result.verdict,confidence:result.confidence,reason:result.reason,ts:started,order:order};
        });
        if(!returned.size)return {verdicts:[],usage:r.usage,errors:r.errors||[]};
        return cacheTask(function(){
          if(epoch!==cacheEpoch)return staleModel();
          return storageGet({verdictCache:{}}).then(function(latest){
            if(epoch!==cacheEpoch)return staleModel();
            var before=pruneCache(latest.verdictCache||{},ttlMs), merged=Object.assign({},before);
            Object.keys(entries).forEach(function(k){
              var old=merged[k],next=entries[k];
              if(!old||old.ts<next.ts||(old.ts===next.ts&&(old.order||0)<next.order))merged[k]=next;
            });
            return cacheWrite({verdictCache:merged}).then(function(){
              // A toggle can arrive while storage.set is outstanding.
              // Undo only this unfinished write while holding cacheQueue;
              // later clears and new flights will see the prior durable cache.
              if(epoch!==cacheEpoch)return cacheWrite({verdictCache:before}).then(staleModel);
              // Respond using the committed winner, never an obsolete result.
              return {verdicts:Array.from(returned,function(id){return verdictFromEntry(id,merged[keys.get(id)]);}),usage:r.usage,errors:r.errors||[]};
            });
          });
        });
      });
    });
    inFlightBatches.set(flightKey,flight);
    function release(){if(inFlightBatches.get(flightKey)===flight)inFlightBatches.delete(flightKey);}
    flight.then(release,release);
    return flight;
  }
  function endpointAllowed(base){
    return new Promise(function(resolve){BoothEndpointAccess.hasFor(base,chrome,resolve);});
  }
  function judgeModel(items) {
    var epoch=cacheEpoch;
    // Wait only for earlier cache writes/clear, not for other inference.
    return cacheQueue.then(function(){
      if(epoch!==cacheEpoch)return null;
      return Promise.all([
        new Promise(function(resolve){chrome.storage.sync.get({
          enabled:true,backend:"jev",jevBaseUrl:"https://api.typesafe.ai/v1",jevModel:"jev-latest",
          layaBaseUrl:"http://127.0.0.1:8000/v1",layaModel:"laya-multilingual",
          llmBaseUrl:"https://api.sakana.ai/v1",llmModel:"fugu-max",cacheTtlHours:DEFAULT_CACHE_TTL_HOURS
        },resolve);}),
        readCredentials(), storageGet({credentialUpdatePending:false})
      ]);
    }).then(function(results){
      if(!results||epoch!==cacheEpoch)return staleModel();
      if(results[2].credentialUpdatePending)return {verdicts:[],error:"設定の保存を完了してください。ルール判定は利用できます。"};
      var s=results[0],local=results[1],backend=s.backend||"jev",cfg;
      if(s.enabled===false)return staleModel();
      if(backend==="jev")cfg={kind:"systemone",label:"Jev",baseUrl:s.jevBaseUrl,model:s.jevModel,apiKey:local.jevApiKey};
      else if(backend==="laya")cfg=/^booth-personal-[a-f0-9]{12}$/.test(s.layaModel||"")?
        {kind:"personal",label:"個人Laya",baseUrl:"http://127.0.0.1:8765",model:s.layaModel,apiKey:local.preferenceToken}:
        {kind:"systemone",label:"Laya",baseUrl:s.layaBaseUrl,model:s.layaModel,apiKey:""};
      else if(backend==="chat")cfg={kind:"chat",label:"LLM",baseUrl:s.llmBaseUrl,model:s.llmModel,apiKey:local.llmApiKey};
      else return {verdicts:[],error:"判定バックエンドが未設定です（設定ページで選択してください）"};
      if(!cfg.baseUrl||!cfg.model||(cfg.kind!=="systemone"&&!cfg.apiKey)||(backend==="jev"&&!cfg.apiKey))
        return {verdicts:[],error:cfg.label+"未設定（設定ページで base URL・モデル・APIキーを入力してください）"};
      return endpointAllowed(cfg.baseUrl).then(function(allowed){
      if(epoch!==cacheEpoch)return staleModel();
      if(!allowed)return {verdicts:[],error:"接続先が許可されていません。設定ページから許可してください。"};
      var ttlMs=(typeof s.cacheTtlHours==="number"&&s.cacheTtlHours>0?s.cacheTtlHours:DEFAULT_CACHE_TTL_HOURS)*3600000;
      var verdicts=[], errors=[], usage=null;
      var batches=[], seenIds=new Set();
      var unique=items.filter(function(x){if(!x||x.id==null||seenIds.has(String(x.id)))return false;seenIds.add(String(x.id));return true;});
      for(var i=0;i<unique.length;i+=BATCH_SIZE)batches.push(unique.slice(i,i+BATCH_SIZE));
      var chain=Promise.resolve();
      batches.forEach(function(batch){
        chain=chain.then(function(){
          if(epoch!==cacheEpoch)return;
          return batchFingerprint(backend,cfg,batch).then(function(digest){
            if(epoch!==cacheEpoch)return;
            return judgeBatch(batch,digest,cfg,epoch,ttlMs).then(function(r){
              if(r.stale||epoch!==cacheEpoch)return;
              (r.verdicts||[]).forEach(function(v){verdicts.push(v);});
              (r.errors||[]).forEach(function(x){errors.push(x);});
              if(r.usage){if(!usage)usage={input:0,output:0};usage.input+=r.usage.input||0;usage.output+=r.usage.output||0;}
            });
          });
        });
      });
      return chain.then(function(){
        if(epoch!==cacheEpoch)return staleModel();
        return {verdicts:verdicts,usage:usage,errors:errors};
      });
      });
    });
  }

  function registerMessages() {
    // Only fresh installs adopt the stronger initial display policy.
    // Updates and pre-existing synchronized settings keep their prior values.
    if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function(details){
      if (!details || details.reason!=="install") return;
      chrome.storage.sync.get({r6Threshold:null,borderlineBehavior:null},function(old){
        var initial={};
        if(old.r6Threshold===null)initial.r6Threshold=8;
        if(old.borderlineBehavior===null)initial.borderlineBehavior="hide";
        if(Object.keys(initial).length)chrome.storage.sync.set(initial);
      });
    });
    if(chrome.storage.onChanged)chrome.storage.onChanged.addListener(cacheSettingsChanged);
    if(chrome.permissions&&chrome.permissions.onRemoved)chrome.permissions.onRemoved.addListener(function(){cacheEpoch++;});
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if(msg.type==="credentialStatus"){
        credentialStatus().then(sendResponse,function(){sendResponse({ok:false,error:true});});return true;
      }
      if(msg.type==="credentialEditor"||msg.type==="credentialSave"){
        if(!trustedOptions(sender)){sendResponse({ok:false,error:"Not authorized"});return true;}
        var work=msg.type==="credentialEditor"?credentials().editor():saveCredentials(msg);
        work.then(sendResponse,function(){sendResponse({ok:false,error:"認証情報を安全に保存できませんでした"});});return true;
      }
      if (msg.type === "openPersonalSetup") {
        chrome.runtime.openOptionsPage(function () { sendResponse({ok:!chrome.runtime.lastError}); });
        return true;
      }
      if (msg.type === "savePersonalSetup") {
        if (!trustedOptions(sender)) { sendResponse({ok:false,error:"Not authorized"});return true; }
        // Preserve unrelated credentials and settings; do not train or switch modes.
        var task = credentialQueue.then(async function () {
          var current = await credentials().editor();
          if (!current.ok) throw new Error("Credential read failure");
          return credentials().save(Object.assign({},current.credentials,{preferenceToken:msg.token}),false);
        });
        credentialQueue=task.catch(function(){});
        task.then(sendResponse,function(){sendResponse({ok:false,error:"接続キーを保存できませんでした"});}); return true;
      }
      if (msg.type === "applyPreferences" || msg.type === "preferenceStatus") {
        preferenceRequest(msg.type === "preferenceStatus").then(sendResponse, function () { sendResponse({ok:false,error:"更新状態を取得できません"}); });
        return true;
      }
      if (msg.type === "manualAction") {
        manualAction(msg).then(sendResponse, function (err) {
          sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
        });
        return true;
      }
      if (msg.type === "judgeModel") {
        judgeModel(msg.items || []).then(sendResponse,function(){sendResponse({verdicts:[],error:"モデルのキャッシュ処理に失敗しました"});});
        return true;
      }
      if (msg.type === "judgeLLM") {
        // v0.1 name, kept as an alias for older content scripts.
        judgeModel(msg.items || []).then(sendResponse,function(){sendResponse({verdicts:[],error:"モデルのキャッシュ処理に失敗しました"});});
        return true;
      }
      if (msg.type === "invalidateModelFlights") {
        // Explicit OFF fence. Advance before acknowledging so a subsequent
        // ON request can neither join nor read an unfinished old flight.
        cacheEpoch++;sendResponse({ok:true});return true;
      }
      if (msg.type === "clearCache") {
        clearCache().then(function(revision){sendResponse({ok:true,revision:revision.id});},function(){sendResponse({ok:false,error:"キャッシュ削除に失敗しました"});});
        return true;
      }
      if (msg.type === "testChat") {
        if(!trustedOptions(sender)){sendResponse({ok:false,error:"Not authorized"});return true;}
        var url = (msg.baseUrl || "").replace(/\/+$/, "") + "/models";
        endpointAllowed(msg.baseUrl).then(function(allowed){
        if(!allowed)throw new Error("接続先が許可されていません");
        return fetchWithTimeout(
          url,
          { method: "GET", headers: { Authorization: "Bearer " + (msg.apiKey || "") } },
          20000
        );})
          .then(function (res) {
            if (!res.ok) throw new Error("HTTP " + res.status);
            return res.json();
          })
          .then(function (json) {
            var ids = ((json && json.data) || []).map(function (m) { return m.id; }).slice(0, 20);
            sendResponse({ ok: true, models: ids });
          })
          .catch(function (err) {
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
          });
        return true;
      }
      if (msg.type === "testSystemOne") {
        if(!trustedOptions(sender)){sendResponse({ok:false,error:"Not authorized"});return true;}
        // A real one-question call: Jev / Laya have no GET /models endpoint
        // (laya-serve 0.7.1 returns 404 for it), so the only honest
        // connectivity check is a minimal judgment.
        var probe = [{
          id: "test", title: "テスト商品", shop: "テストショップ",
          price: "¥ 100", category: "3Dモデル",
          pageShopCount: 1, pageSameTitleCount: 1,
        }];
        var t0 = Date.now();
        endpointAllowed(msg.baseUrl).then(function(allowed){
          if(!allowed)throw new Error("接続先が許可されていません");
          return callSystemOneBatch(msg.baseUrl || "", msg.apiKey || "", msg.model || "jev-latest", probe);
        })
          .then(function (r) {
            var v = systemOneVerdicts(probe, r.resp, "test")[0];
            sendResponse({
              ok: true,
              model: (r.resp && r.resp.model) || msg.model,
              ms: Date.now() - t0,
              probe: v ? v.verdict + "（確信度" + (v.confidence === null ? "—" : v.confidence.toFixed(2)) + "）" : "—",
            });
          })
          .catch(function (err) {
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) });
          });
        return true;
      }
      return false;
    });
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    registerMessages();
  }

  // Exported for the Node verification harness (extension-v0.2-test/).
  // In the service worker, `module` is undefined and this is a no-op.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      buildSystemOneBody: buildSystemOneBody,
      parseSystemOneAnswer: parseSystemOneAnswer,
      systemOneVerdicts: systemOneVerdicts,
      judgeSystemOne: judgeSystemOne,
      judgeChat: judgeChat,
      cacheKey: cacheKey,
      batchFingerprint: batchFingerprint,
      pruneCache: pruneCache,
      CACHE_VERSION: CACHE_VERSION,
      DEFAULT_CACHE_TTL_HOURS: DEFAULT_CACHE_TTL_HOURS,
      buildPageContext: batchCounts,
      JEV_INSTRUCTIONS: JEV_INSTRUCTIONS,
      JEV_CRITERIA: JEV_CRITERIA,
      JEV_OPTIONS: JEV_OPTIONS,
      BATCH_SIZE: BATCH_SIZE,
      MAX_ATTEMPTS: MAX_ATTEMPTS,
      BACKOFF_BASE_MS: BACKOFF_BASE_MS,
      CALL_TIMEOUT_MS: CALL_TIMEOUT_MS,
    };
  }
})();
