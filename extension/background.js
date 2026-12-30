// BOOTH AISLOPフィルター — background service worker (v0.2)
// Owns all model calls (keeps API keys out of the page) and caches verdicts
// in chrome.storage.local (24h default, per item id + backend + model +
// cache version).
//
// Adapters share one interface:
//   judge(items, cfg) -> Promise<[{id, verdict, confidence, reason}]>
// verdicts use the extension vocabulary: "hidden" | "borderline" | "show".
//
//   jev  : TypeSafe Jev, POST {baseUrl}/systemone, batched ~30 Choice
//          questions per call. Verified 2026-12-31 on the same 60 items:
//          85.0% agreement with the unverified R1-R5 baseline (agreement,
//          not accuracy — the baseline has no verified labels), median
//          510ms/item, ~$0.0018/page. Retries are mandatory: the VM egress
//          proxy drops connections (up to 4 attempts with backoff were
//          needed for 60/60).
//   laya : the same System One shape against a local laya-serve (default
//          http://127.0.0.1:8000/v1). EXPERIMENTAL — the 2026-12-31
//          verification found Laya 0.7.1 multilingual unusable on this task
//          (30.0% agreement, 27 legitimate items over-hidden, Noul almost
//          always yes, confidence uncalibrated). Offered only because some
//          users prefer a free local model; it is not the default.
//   chat : OpenAI-compatible chat completions (Sakana Fugu Max v2, local
//          Neutrino-2). No confidence is reported, so the auto-hide
//          confidence threshold does not apply to this backend.
(function () {
  "use strict";

  // --- Jev / System One question wording, copied verbatim from the verified
  // test (laya-test/jev-test/judge_jev.py + batch_smoke.py). Do not reword:
  // the 85.0% agreement was measured with exactly this text.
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
  var CACHE_VERSION = "v3";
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

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function fetchWithTimeout(url, options, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms || 30000);
    options.signal = controller.signal;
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
    var shop = {};
    var digitlessCounts = {};
    items.forEach(function (it) {
      shop[it.shop] = (shop[it.shop] || 0) + 1;
      digitlessCounts[it.shop] = digitlessCounts[it.shop] || {};
      var d = digitless(it.title);
      digitlessCounts[it.shop][d] = (digitlessCounts[it.shop][d] || 0) + 1;
    });
    return { shop: shop, digitless: digitlessCounts };
  }

  // One shared state (an item list) + one Choice question per item, exactly
  // the batching envelope verified by batch_smoke.py (10 questions in one
  // call, 450ms, verdicts identical to single calls).
  // variant 0: options + criteria (the shape that produced the 85.0%);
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
        return res.text().then(function (t) {
          var err = new Error("SystemOne HTTP " + res.status + ": " + (t || "").slice(0, 200));
          err.status = res.status;
          throw err;
        });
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

  // Adapter: OpenAI-compatible chat completions (Sakana Fugu Max v2, local
  // Neutrino-2). Same batching as v0.1; chat models report no confidence.
  function callChat(baseUrl, apiKey, model, items) {
    var url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
    var userContent = JSON.stringify(
      items.map(function (it) {
        return { id: it.id, title: it.title, shop: it.shop, price: it.price, category: it.category };
      })
    );
    return fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + apiKey,
        },
        body: JSON.stringify({
          model: model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userContent },
          ],
          temperature: 0,
        }),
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

  function cacheKey(backend, model, id) {
    return backend + "|" + model + "|" + CACHE_VERSION + "|" + id;
  }

  function pruneCache(cache, ttlMs) {
    var now = Date.now();
    var kept = {};
    Object.keys(cache || {}).forEach(function (k) {
      var e = cache[k];
      // Drop entries written under a different cache version (the judging
      // logic changed since) or older than the TTL. v0.1/v0.2 keys have
      // only three parts, so their third segment is the item id, never
      // the version — they are dropped too.
      var version = k.split("|")[2];
      if (e && version === CACHE_VERSION && now - e.ts < ttlMs) kept[k] = e;
    });
    return kept;
  }

  // Dispatch: pick the adapter from settings.backend and judge the items
  // not already in the cache. The API key lives in local storage (never
  // synced); base URL + model live in sync storage.
  function judgeModel(items) {
    return Promise.all([
      new Promise(function (resolve) {
        chrome.storage.sync.get(
          {
            backend: "jev",
            jevBaseUrl: "https://api.typesafe.ai/v1", jevModel: "jev-latest",
            layaBaseUrl: "http://127.0.0.1:8000/v1", layaModel: "laya-multilingual",
            llmBaseUrl: "https://api.sakana.ai/v1", llmModel: "fugu-max",
            cacheTtlHours: DEFAULT_CACHE_TTL_HOURS,
          },
          resolve
        );
      }),
      storageGet({ jevApiKey: "", llmApiKey: "", verdictCache: {} }),
    ]).then(function (results) {
      var s = results[0];
      var local = results[1];
      var backend = s.backend || "jev";
      var cfg = null;
      if (backend === "jev") {
        cfg = { kind: "systemone", label: "Jev", baseUrl: s.jevBaseUrl, model: s.jevModel, apiKey: local.jevApiKey };
      } else if (backend === "laya") {
        cfg = { kind: "systemone", label: "Laya", baseUrl: s.layaBaseUrl, model: s.layaModel, apiKey: "" };
      } else if (backend === "chat") {
        cfg = { kind: "chat", label: "LLM", baseUrl: s.llmBaseUrl, model: s.llmModel, apiKey: local.llmApiKey };
      } else {
        return { verdicts: [], error: "判定バックエンドが未設定です（設定ページで選択してください）" };
      }
      if (!cfg.baseUrl || !cfg.model || (cfg.kind !== "systemone" && !cfg.apiKey) ||
          (backend === "jev" && !cfg.apiKey)) {
        return { verdicts: [], error: cfg.label + "未設定（設定ページで base URL・モデル・APIキーを入力してください）" };
      }
      var ttlMs = (typeof s.cacheTtlHours === "number" ? s.cacheTtlHours : DEFAULT_CACHE_TTL_HOURS) * 60 * 60 * 1000;
      var cache = pruneCache(local.verdictCache || {}, ttlMs);
      var now = Date.now();
      var verdicts = [];
      var todo = [];
      items.forEach(function (it) {
        var cached = cache[cacheKey(backend, cfg.model, it.id)];
        if (cached) {
          verdicts.push({
            id: String(it.id),
            verdict: cached.verdict,
            confidence: typeof cached.confidence === "number" ? cached.confidence : null,
            reason: cached.reason || "",
          });
        } else {
          todo.push(it);
        }
      });
      if (!todo.length) return { verdicts: verdicts };
      var run = cfg.kind === "systemone"
        ? judgeSystemOne(todo, cfg)
        : judgeChat(todo, cfg).then(function (r) {
            return { verdicts: r.verdicts, usage: null, errors: r.errors };
          });
      return run.then(function (r) {
        var vs = r.verdicts;
        vs.forEach(function (v) {
          verdicts.push(v);
          cache[cacheKey(backend, cfg.model, v.id)] = {
            verdict: v.verdict, confidence: v.confidence, reason: v.reason, ts: now,
          };
        });
        return storageSet({ verdictCache: cache }).then(function () {
          return { verdicts: verdicts, usage: r.usage || null, errors: r.errors || [] };
        });
      });
    });
  }

  function registerMessages() {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (msg.type === "judgeModel") {
        judgeModel(msg.items || []).then(sendResponse);
        return true;
      }
      if (msg.type === "judgeLLM") {
        // v0.1 name, kept as an alias for older content scripts.
        judgeModel(msg.items || []).then(sendResponse);
        return true;
      }
      if (msg.type === "clearCache") {
        storageSet({ verdictCache: {} }).then(function () { sendResponse({ ok: true }); });
        return true;
      }
      if (msg.type === "testChat") {
        var url = (msg.baseUrl || "").replace(/\/+$/, "") + "/models";
        fetchWithTimeout(
          url,
          { method: "GET", headers: { Authorization: "Bearer " + (msg.apiKey || "") } },
          20000
        )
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
        // A real one-question call: Jev / Laya have no GET /models endpoint
        // (laya-serve 0.7.1 returns 404 for it), so the only honest
        // connectivity check is a minimal judgment.
        var probe = [{
          id: "test", title: "テスト商品", shop: "テストショップ",
          price: "¥ 100", category: "3Dモデル",
          pageShopCount: 1, pageSameTitleCount: 1,
        }];
        var t0 = Date.now();
        callSystemOneBatch(
          msg.baseUrl || "", msg.apiKey || "", msg.model || "jev-latest", probe
        )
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
