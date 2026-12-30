// BOOTH AISLOPフィルター — content script (v0.2)
// Runs on booth.pm browse / search pages. Extracts item cards, judges them
// with the local heuristic rules (rules.js, R1-R6) and, when configured,
// with a model via the background service worker (Jev / Laya / chat LLM).
//
// Pipeline (design: extension-v0.2-design.md):
//  1. Heuristic first — instant, local, no network. Strong matches hide
//     the moment the card renders. R1-R6 are re-evaluated on the WHOLE page
//     whenever new cards appear, because R1/R5/R6 depend on page-level
//     counts (same-shop totals, digitless-title groups).
//  2. The model judges borderline items only (hybrid, the default) or all
//     non-hidden items (llm mode), progressively per batch: a batch's
//     verdicts hide their cards when the batch arrives (the answers in one
//     batch arrive together; across batches the hiding is progressive).
//     MutationObserver feeds newly scrolled-in cards into the same pipeline.
//  3. Deterministic rules always win over the model: a heuristic hidden
//     item stays hidden even if the model says show (the verified Jev
//     weakness — lenient on borderline — is covered by R1-R6 on top).
//  4. A model "hide" becomes a real hide only when its confidence is a
//     number at or above the auto-hide threshold (default 0.7, from the
//     Jev calibration in extension-v0.2-report.md). A System One hide with
//     unknown (null) confidence never auto-hides — it stays borderline
//     (fail-safe, fixed in v0.2.1). Chat backends report no confidence, so
//     the threshold does not apply to them and their hides apply as-is.
//  5. Filter OFF restores the page to its natural state (hidden items shown,
//     badges removed) and stops all judging and hiding, including for cards
//     that arrive while off. Turning it back on re-runs the full pipeline.
//
// Hidden items are replaced by a 1-line collapsed row (reason + restore
// button), not display:none, so the scroll position stays stable. The
// "remove" hide style (v0.1 behavior) is still available in settings.
(function () {
  "use strict";

  var CARD_SEL = "li.item-card[data-product-id]";
  var PANEL_ID = "booth-slop-panel";

  var DEFAULTS = {
    enabled: true,
    mode: "hybrid", // heuristic | llm | hybrid
    backend: "jev", // jev | laya | chat
    jevBaseUrl: "https://api.typesafe.ai/v1",
    jevModel: "jev-latest",
    layaBaseUrl: "http://127.0.0.1:8000/v1",
    layaModel: "laya-multilingual",
    llmBaseUrl: "https://api.sakana.ai/v1",
    llmModel: "fugu-max",
    rules: { r1: true, r2: true, r3: true, r4: true, r5: true, r6: true },
    r6Threshold: 8,
    autoHideConfidence: 0.7,
    borderlineBehavior: "badge", // badge | hide
    hideStyle: "collapse", // collapse | remove
    panelVerbosity: "full", // full | compact
  };

  var settings = JSON.parse(JSON.stringify(DEFAULTS));
  var modelConfigured = false;
  var lastModelError = "";
  // id -> { el, data, heuristicVerdict, heuristicReasons, modelVerdict,
  //         verdict, reasons, collapsedRow }
  var seen = new Map();
  var userShown = new Set();
  var modelPending = new Set();
  var panelListOpen = false;

  function extractCard(el) {
    var id = el.getAttribute("data-product-id");
    var titleEl = el.querySelector(".item-card__title-anchor--multiline");
    var shopEl = el.querySelector(".item-card__shop-name");
    var priceEl = el.querySelector(".price");
    var catEl = el.querySelector(".item-card__category-anchor");
    return {
      id: id,
      title: (titleEl ? titleEl.textContent : "").trim().replace(/\s+/g, " "),
      shop: (shopEl ? shopEl.textContent : "").trim(),
      price: (priceEl ? priceEl.textContent : "").trim(),
      category: (catEl ? catEl.textContent : "").trim(),
    };
  }

  function loadSettings() {
    return new Promise(function (resolve) {
      chrome.storage.sync.get(
        {
          enabled: DEFAULTS.enabled, mode: DEFAULTS.mode, backend: DEFAULTS.backend,
          jevBaseUrl: DEFAULTS.jevBaseUrl, jevModel: DEFAULTS.jevModel,
          layaBaseUrl: DEFAULTS.layaBaseUrl, layaModel: DEFAULTS.layaModel,
          llmBaseUrl: DEFAULTS.llmBaseUrl, llmModel: DEFAULTS.llmModel,
          rules: DEFAULTS.rules, r6Threshold: DEFAULTS.r6Threshold,
          autoHideConfidence: DEFAULTS.autoHideConfidence,
          borderlineBehavior: DEFAULTS.borderlineBehavior,
          hideStyle: DEFAULTS.hideStyle, panelVerbosity: DEFAULTS.panelVerbosity,
        },
        function (s) {
          settings.enabled = s.enabled !== false;
          settings.mode = s.mode || DEFAULTS.mode;
          settings.backend = s.backend || DEFAULTS.backend;
          settings.jevBaseUrl = s.jevBaseUrl || DEFAULTS.jevBaseUrl;
          settings.jevModel = s.jevModel || DEFAULTS.jevModel;
          settings.layaBaseUrl = s.layaBaseUrl || DEFAULTS.layaBaseUrl;
          settings.layaModel = s.layaModel || DEFAULTS.layaModel;
          settings.llmBaseUrl = s.llmBaseUrl || DEFAULTS.llmBaseUrl;
          settings.llmModel = s.llmModel || DEFAULTS.llmModel;
          settings.rules = Object.assign(
            JSON.parse(JSON.stringify(DEFAULTS.rules)), s.rules || {}
          );
          settings.r6Threshold = typeof s.r6Threshold === "number" ? s.r6Threshold : DEFAULTS.r6Threshold;
          settings.autoHideConfidence = typeof s.autoHideConfidence === "number" ? s.autoHideConfidence : DEFAULTS.autoHideConfidence;
          settings.borderlineBehavior = s.borderlineBehavior || DEFAULTS.borderlineBehavior;
          settings.hideStyle = s.hideStyle || DEFAULTS.hideStyle;
          settings.panelVerbosity = s.panelVerbosity || DEFAULTS.panelVerbosity;
          chrome.storage.local.get(
            { jevApiKey: "", llmApiKey: "", userShown: [] },
            function (l) {
              if (settings.backend === "jev") {
                modelConfigured = Boolean(settings.jevBaseUrl && settings.jevModel && l.jevApiKey);
              } else if (settings.backend === "laya") {
                modelConfigured = Boolean(settings.layaBaseUrl && settings.layaModel);
              } else if (settings.backend === "chat") {
                modelConfigured = Boolean(settings.llmBaseUrl && settings.llmModel && l.llmApiKey);
              } else {
                modelConfigured = false;
              }
              userShown = new Set(l.userShown || []);
              resolve();
            }
          );
        }
      );
    });
  }

  function saveUserShown() {
    chrome.storage.local.set({ userShown: Array.from(userShown) });
  }

  function digitless(title) {
    return (title || "").replace(/\d+/g, "#");
  }

  // Attach whole-page counts to every item's data: R1/R5/R6 and the model's
  // page-context sentence all need the full page, not one batch.
  function computePageContext() {
    var shopCounts = {};
    var digitlessCounts = {};
    seen.forEach(function (item) {
      var d = item.data;
      shopCounts[d.shop] = (shopCounts[d.shop] || 0) + 1;
      digitlessCounts[d.shop] = digitlessCounts[d.shop] || {};
      var key = digitless(d.title);
      digitlessCounts[d.shop][key] = (digitlessCounts[d.shop][key] || 0) + 1;
    });
    seen.forEach(function (item) {
      var d = item.data;
      d.pageShopCount = shopCounts[d.shop] || 0;
      d.pageSameTitleCount = (digitlessCounts[d.shop] || {})[digitless(d.title)] || 0;
    });
  }

  // Effective verdict: user restore > heuristic hidden > model (gated by
  // confidence) > heuristic borderline > show.
  //
  // The confidence gate applies to System One backends (Jev/Laya), which
  // report a confidence per verdict: a hide auto-hides only when its
  // confidence is a number at or above the threshold. A null confidence
  // never auto-hides — it falls back to borderline (fail-safe, v0.2.1:
  // the old code treated null as passing). Chat backends report no
  // confidence at all, so the gate does not apply to them; their hides
  // apply as-is. The `gated` flag on the model verdict records which case
  // it is (set in requestModel from the backend in use when sent).
  function effectiveVerdict(item) {
    if (userShown.has(item.data.id)) return { verdict: "show", reasons: [] };
    if (item.heuristicVerdict === "hidden") {
      return { verdict: "hidden", reasons: item.heuristicReasons };
    }
    var mv = item.modelVerdict;
    if (mv) {
      if (mv.verdict === "hidden") {
        if (mv.gated) {
          if (typeof mv.confidence === "number" && mv.confidence >= settings.autoHideConfidence) {
            return { verdict: "hidden", reasons: [mv.reason] };
          }
          return {
            verdict: "borderline",
            reasons: [mv.reason + (typeof mv.confidence === "number"
              ? "（確信度が低いため非表示にしません）"
              : "（確信度が不明のため非表示にしません）")],
          };
        }
        return { verdict: "hidden", reasons: [mv.reason] };
      }
      if (mv.verdict === "borderline") {
        if (settings.borderlineBehavior === "hide") {
          return { verdict: "hidden", reasons: [mv.reason] };
        }
        return { verdict: "borderline", reasons: [mv.reason] };
      }
      return { verdict: "show", reasons: [] };
    }
    if (item.heuristicVerdict === "borderline") {
      if (settings.borderlineBehavior === "hide") {
        return { verdict: "hidden", reasons: item.heuristicReasons };
      }
      return { verdict: "borderline", reasons: item.heuristicReasons };
    }
    return { verdict: "show", reasons: [] };
  }

  // The filter-off gate (v0.2.1): nothing may hide while the filter is
  // off, whatever called this — including model responses that arrive
  // after the user turned filtering off. When off, the card is shown.
  function refreshItem(item) {
    if (!settings.enabled) {
      item.verdict = "show";
      item.reasons = [];
      showCard(item);
      return;
    }
    var eff = effectiveVerdict(item);
    item.verdict = eff.verdict;
    item.reasons = eff.reasons;
    if (eff.verdict === "hidden") {
      hideCard(item);
    } else {
      showCard(item);
      if (eff.verdict === "borderline") markBorderline(item);
    }
  }

  function collapseCard(item) {
    item.el.classList.add("booth-slop-collapsed");
    if (!item.collapsedRow) {
      var row = document.createElement("div");
      row.className = "booth-slop-collapsed-row";
      var label = document.createElement("span");
      label.className = "booth-slop-collapsed-label";
      row.appendChild(label);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "booth-slop-btn";
      btn.textContent = "戻す";
      btn.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        restoreItem(item.data.id);
      });
      row.appendChild(btn);
      item.el.insertBefore(row, item.el.firstChild);
      item.collapsedRow = row;
    }
    var labelEl = item.collapsedRow.querySelector(".booth-slop-collapsed-label");
    labelEl.textContent =
      "非表示： " + (item.reasons[0] || "AISLOP判定") + " — 「" + item.data.title + "」";
    labelEl.title = (item.reasons || []).join("\n");
  }

  function removeCollapsedRow(item) {
    if (item.collapsedRow) {
      item.collapsedRow.remove();
      item.collapsedRow = null;
    }
    item.el.classList.remove("booth-slop-collapsed");
  }

  function hideCard(item) {
    if (settings.hideStyle === "remove") {
      item.el.style.display = "none";
      removeCollapsedRow(item);
    } else {
      item.el.style.display = "";
      collapseCard(item);
    }
    item.el.classList.add("booth-slop-hidden");
    var badge = item.el.querySelector(".booth-slop-badge");
    if (badge) badge.remove();
  }

  function showCard(item) {
    item.el.style.display = "";
    item.el.classList.remove("booth-slop-hidden");
    removeCollapsedRow(item);
    // A shown card carries no badge: drop a stale "要確認" badge left over
    // from an earlier borderline verdict (v0.2.1).
    var badge = item.el.querySelector(".booth-slop-badge");
    if (badge) badge.remove();
  }

  function markBorderline(item) {
    var titleEl = item.el.querySelector(".item-card__title");
    if (!titleEl || item.el.querySelector(".booth-slop-badge")) return;
    var badge = document.createElement("span");
    badge.className = "booth-slop-badge";
    badge.textContent = "要確認";
    badge.title = (item.reasons || []).join("\n");
    titleEl.appendChild(badge);
  }

  function restoreItem(id) {
    userShown.add(id);
    saveUserShown();
    var item = seen.get(id);
    if (item) {
      item.verdict = "show";
      item.reasons = [];
      showCard(item);
    }
    renderPanel();
  }

  function collectNewCards() {
    var fresh = [];
    // Prune entries whose card element left the DOM (BOOTH re-rendered the
    // list). A removed card is re-collected below if it comes back, and its
    // model verdict is re-read from the background cache, so nothing is
    // lost by pruning the stale element reference (v0.2.1).
    seen.forEach(function (item, id) {
      if (item.el && !item.el.isConnected) seen.delete(id);
    });
    document.querySelectorAll(CARD_SEL).forEach(function (el) {
      var data = extractCard(el);
      if (!data.id || !data.title) return;
      var existing = seen.get(data.id);
      if (existing) {
        if (existing.el !== el) {
          // Same product, new DOM node (BOOTH replaced the card): rebind
          // and re-apply the stored verdict to the new element.
          existing.el = el;
          existing.collapsedRow = null;
          refreshItem(existing);
        }
        return;
      }
      seen.set(data.id, {
        el: el, data: data,
        heuristicVerdict: "show", heuristicReasons: [],
        modelVerdict: null, verdict: "show", reasons: [],
        collapsedRow: null,
      });
      fresh.push(data);
    });
    return fresh;
  }

  function judgeHeuristicAll() {
    var all = [];
    seen.forEach(function (item) { all.push(item.data); });
    if (!all.length) return;
    var verdicts = BoothSlopRules.judgeAll(all, { rules: settings.rules });
    if (settings.rules.r6) {
      verdicts = BoothSlopRules.applyR6(all, verdicts, settings.r6Threshold);
    }
    verdicts.forEach(function (v) {
      var item = seen.get(v.id);
      if (!item) return;
      item.heuristicVerdict = v.verdict;
      item.heuristicReasons = v.reasons || [];
      refreshItem(item);
    });
  }

  function requestModel(items) {
    if (!items.length) return;
    // The backend in use when the request is sent decides whether the
    // confidence gate applies to the answers (System One: gated, chat:
    // ungated — chat backends report no confidence). Recorded per verdict
    // below; a later backend switch does not rewrite verdicts already
    // received.
    var backendAtSend = settings.backend;
    items.forEach(function (d) { modelPending.add(d.id); });
    chrome.runtime.sendMessage(
      { type: "judgeModel", items: items },
      function (resp) {
        items.forEach(function (d) { modelPending.delete(d.id); });
        if (!resp) {
          // The background did not answer at all (e.g. the service worker
          // died): surface it instead of silently dropping the batch.
          lastModelError = "モデルからの応答がありませんでした" +
            (chrome.runtime.lastError ? "（" + chrome.runtime.lastError.message + "）" : "");
          renderPanel();
          return;
        }
        // Batch failures must reach the user (v0.2.1): the background now
        // returns resp.errors (one line per failed batch). The last error
        // stays visible until a later call fully succeeds or the user
        // dismisses it from the panel.
        if (resp.error) {
          lastModelError = resp.error;
        } else if (resp.errors && resp.errors.length) {
          lastModelError = resp.errors.join(" / ");
        } else {
          lastModelError = "";
        }
        (resp.verdicts || []).forEach(function (v) {
          var item = seen.get(v.id);
          if (!item || userShown.has(v.id)) return;
          item.modelVerdict = {
            verdict: v.verdict,
            confidence: typeof v.confidence === "number" ? v.confidence : null,
            reason: v.reason || "",
            gated: backendAtSend !== "chat",
          };
          refreshItem(item);
        });
        renderPanel();
      }
    );
  }

  function processPage(llmPass, forceRefresh) {
    var countBefore = seen.size;
    var fresh = collectNewCards();
    if (!settings.enabled) {
      // Disabled: track new cards but judge nothing and send nothing.
      // Re-enabling re-runs the pipeline (setEnabledState -> processPage),
      // so cards that arrived while off get judged then.
      renderPanel();
      return;
    }
    ensureObserver();
    // Page-dependent rules also change when cards are removed. Explicit
    // re-enabling or undoing restores must reapply verdicts even if the
    // list itself is unchanged. Cached/pending model results remain intact.
    if (forceRefresh || fresh.length || seen.size !== countBefore) {
      computePageContext();
      judgeHeuristicAll();
    }
    if (!llmPass || !modelConfigured || settings.mode === "heuristic") {
      renderPanel();
      return;
    }
    // Progressive per batch: send the items that just appeared (and only
    // those) now; a batch's verdicts hide their cards when the batch
    // arrives. Items already sent, or already model-judged, are not re-sent.
    var toJudge = [];
    seen.forEach(function (item) {
      if (item.modelVerdict || modelPending.has(item.data.id)) return;
      if (settings.mode === "llm") {
        if (item.heuristicVerdict !== "hidden") toJudge.push(item.data);
      } else if (settings.mode === "hybrid") {
        if (item.heuristicVerdict === "borderline") toJudge.push(item.data);
      }
    });
    if (toJudge.length) requestModel(toJudge);
    renderPanel();
  }

  // Turn filtering on/off (shared by the panel toggle and the popup /
  // background setEnabled message). OFF restores the page to its natural
  // state (hidden items shown, badges removed, verdicts reset) and stops
  // all judging/hiding; ON re-runs the full pipeline.
  function setEnabledState(on) {
    settings.enabled = on;
    chrome.storage.sync.set({ enabled: on });
    if (on) {
      processPage(true, true);
    } else {
      seen.forEach(function (item) {
        item.verdict = "show";
        item.reasons = [];
        showCard(item);
      });
    }
    renderPanel();
  }

  // ---- floating panel ----

  function counts() {
    var hidden = 0;
    var borderline = 0;
    seen.forEach(function (item) {
      if (item.verdict === "hidden" && !userShown.has(item.data.id)) hidden++;
      if (item.verdict === "borderline") borderline++;
    });
    return { total: seen.size, hidden: hidden, borderline: borderline };
  }

  function backendLabel() {
    if (settings.backend === "jev") return "Jev";
    if (settings.backend === "laya") return "Laya（実験的）";
    if (settings.backend === "chat") return "LLM";
    return "ヒューリスティック";
  }

  function ensurePanel() {
    var panel = document.getElementById(PANEL_ID);
    if (panel) return { panel: panel, created: false };
    panel = document.createElement("div");
    panel.id = PANEL_ID;
    document.body.appendChild(panel);
    return { panel: panel, created: true };
  }

  // The panel is re-rendered only when what it shows actually changes
  // (v0.2.1). The old code rewrote innerHTML on every processPage, and
  // that rewrite is itself a DOM mutation the body-wide observer could
  // see — a slow churn loop. The signature covers counts, mode/backend,
  // the error line, the list-open state, and the hidden items' reasons.
  var lastPanelSignature = null;
  function renderPanel() {
    var found = ensurePanel();
    var panel = found.panel;
    var c = counts();
    if (!settings.enabled) {
      var offSig = JSON.stringify(["off", settings.enabled]);
      if (!found.created && offSig === lastPanelSignature) return;
      lastPanelSignature = offSig;
      panel.innerHTML =
        '<div class="booth-slop-head"><span>BOOTH AISLOPフィルター</span>' +
        '<button class="booth-slop-btn" data-act="toggle">OFF → ON</button></div>' +
        '<div class="booth-slop-sub">フィルターはオフです。</div>';
      bindPanel(panel);
      return;
    }
    var hiddenItems = [];
    seen.forEach(function (item) {
      if (item.verdict === "hidden" && !userShown.has(item.data.id)) {
        hiddenItems.push(item);
      }
    });
    var signature = JSON.stringify([
      c.total, c.hidden, c.borderline,
      settings.mode, settings.backend, modelConfigured, lastModelError,
      panelListOpen, settings.panelVerbosity, userShown.size,
      hiddenItems.map(function (item) {
        return item.data.id + "=" + (item.reasons || []).join("|");
      }).join(","),
    ]);
    if (!found.created && signature === lastPanelSignature) return;
    lastPanelSignature = signature;
    var listHtml = "";
    if (panelListOpen && hiddenItems.length) {
      listHtml =
        '<div class="booth-slop-list">' +
        hiddenItems
          .map(function (item) {
            var title = item.data.title.replace(/</g, "&lt;");
            var reason = settings.panelVerbosity === "compact" ? "" :
              '<div class="booth-slop-why">' + (item.reasons || [])
                .map(function (r) { return r.replace(/</g, "&lt;"); })
                .join("<br>") + "</div>";
            return (
              '<div class="booth-slop-row">' +
              '<a href="https://booth.pm/ja/items/' + item.data.id + '" target="_blank" rel="noopener">' + title + "</a>" +
              reason +
              '<button class="booth-slop-btn" data-act="unhide" data-id="' + item.data.id + '">表示する</button>' +
              "</div>"
            );
          })
          .join("") +
        "</div>";
    }
    var modeNote = settings.mode === "heuristic"
      ? "（ヒューリスティック）"
      : "（" + settings.mode + "・" + backendLabel() + (modelConfigured ? "" : "：未設定") + "）";
    panel.innerHTML =
      '<div class="booth-slop-head"><span>BOOTH AISLOPフィルター</span>' +
      '<button class="booth-slop-btn" data-act="toggle">ON → OFF</button></div>' +
      '<div class="booth-slop-sub">' +
      c.total + "件中 " + c.hidden + "件非表示・" + c.borderline + "件要確認" + modeNote +
      (lastModelError
        ? '<br><span class="booth-slop-err">' + lastModelError.replace(/</g, "&lt;") + "</span>" +
          ' <button class="booth-slop-btn" data-act="dismissError">閉じる</button>'
        : "") +
      "</div>" +
      (c.hidden
        ? '<button class="booth-slop-btn" data-act="list">' +
          (panelListOpen ? "非表示を閉じる" : "非表示を見る（" + c.hidden + "件）") +
          "</button>"
        : "") +
      (modelConfigured && settings.mode !== "heuristic"
        ? ' <button class="booth-slop-btn" data-act="rejudge">モデルで再判定</button>'
        : "") +
      (userShown.size
        ? ' <button class="booth-slop-btn" data-act="clearShown">復元をすべて取り消す（' + userShown.size + "件）</button>"
        : "") +
      listHtml;
    bindPanel(panel);
  }

  function bindPanel(panel) {
    panel.querySelectorAll("[data-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-act");
        if (act === "toggle") {
          setEnabledState(!settings.enabled);
        } else if (act === "list") {
          panelListOpen = !panelListOpen;
          renderPanel();
        } else if (act === "unhide") {
          restoreItem(btn.getAttribute("data-id"));
        } else if (act === "dismissError") {
          lastModelError = "";
          renderPanel();
        } else if (act === "clearShown") {
          // Forget all restores: the items are judged again on the next
          // processPage and hidden again if they still qualify.
          userShown.clear();
          saveUserShown();
          processPage(true, true);
        } else if (act === "rejudge") {
          chrome.runtime.sendMessage({ type: "clearCache" }, function () {
            seen.forEach(function (item) { item.modelVerdict = null; });
            modelPending.clear();
            processPage(true);
          });
        }
      });
    });
  }

  // ---- observe dynamically added cards (pagination / infinite scroll) ----
  //
  // The observer watches the listing container — the BOOTH list column
  // (div.market-items) that holds the cards — not the whole body (v0.2.1).
  // That keeps the panel and the extension's own collapsed rows out of the
  // observer's view. If no container can be found it falls back to the
  // cards' <ul>, then to document.body. The target is re-checked on every
  // processPage, so a late-rendered or replaced list is re-attached.
  // Only mutations that add or remove item cards schedule a re-process;
  // the extension's own row/badge insertions carry no cards and are
  // ignored. The 400 ms debounce is kept as a second layer.
  function findListContainer() {
    var first = document.querySelector(CARD_SEL);
    if (first && first.closest) {
      var col = first.closest("div.market-items");
      if (col) return col;
      var ul = first.closest("ul");
      if (ul) return ul;
    }
    return document.body;
  }

  function mutationTouchesCards(m) {
    var nodes = [];
    var i;
    if (m.addedNodes) for (i = 0; i < m.addedNodes.length; i++) nodes.push(m.addedNodes[i]);
    if (m.removedNodes) for (i = 0; i < m.removedNodes.length; i++) nodes.push(m.removedNodes[i]);
    return nodes.some(function (n) {
      if (!n || n.nodeType !== 1) return false;
      if (n.matches && n.matches(CARD_SEL)) return true;
      if (n.querySelector && n.querySelector(CARD_SEL)) return true;
      return false;
    });
  }

  var observer = null;
  var observedTarget = null;
  var observeTimer = null;

  function onMutations(mutations) {
    if (!settings.enabled) return;
    var relevant = false;
    for (var i = 0; i < mutations.length; i++) {
      if (mutationTouchesCards(mutations[i])) { relevant = true; break; }
    }
    if (!relevant) return;
    if (observeTimer) return;
    observeTimer = setTimeout(function () {
      observeTimer = null;
      if (!settings.enabled) return;
      processPage(true);
    }, 400);
  }

  function ensureObserver() {
    var target = findListContainer();
    if (observer && observedTarget === target) return;
    if (observer) observer.disconnect();
    observer = new MutationObserver(onMutations);
    observer.observe(target, { childList: true, subtree: true });
    observedTarget = target;
  }

  function observe() {
    ensureObserver();
  }

  // ---- messages from popup / background ----

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (msg.type === "getStats") {
      var c = counts();
      sendResponse({
        total: c.total,
        hidden: c.hidden,
        borderline: c.borderline,
        enabled: settings.enabled,
        mode: settings.mode,
        backend: settings.backend,
        modelConfigured: modelConfigured,
      });
    } else if (msg.type === "rejudgeLLM") {
      chrome.runtime.sendMessage({ type: "clearCache" }, function () {
        seen.forEach(function (item) { item.modelVerdict = null; });
        modelPending.clear();
        processPage(true);
      });
      sendResponse({ ok: true });
    } else if (msg.type === "setEnabled") {
      setEnabledState(!!msg.enabled);
      sendResponse({ ok: true });
    }
    return true;
  });

  // ---- init ----

  loadSettings().then(function () {
    processPage(true);
    observe();
    // Re-run once after load in case cards render late. processPage
    // itself gates on settings.enabled, so this is a no-op while off.
    setTimeout(function () { processPage(true); }, 1500);
  });
})();
