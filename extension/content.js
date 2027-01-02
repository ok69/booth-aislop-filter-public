// ミルシグ for BOOTH — content script
// BOOTH list extraction and rendering. The pure judgment policy lives in
// judgment.js; rules.js computes product-pattern evidence and the separate
// R6 shop-occupancy evidence. The UI owns explicit actions and preferences.
// Model responses are asynchronous; the mode controls routing, not vice versa.
//
// Hidden items are replaced by a 1-line collapsed row (reason + restore
// button), not display:none, so the scroll position stays stable. The
// "remove" hide style (v0.1 behavior) is still available in settings.
(function () {
  "use strict";

  // Static manifest matches plus a pathname guard; file fixtures are not site pages.
  if (location.protocol === "https:" && !BoothSlopShopPolicy.isListUrl(location.href)) return;
  var CARD_SEL = "li.item-card[data-product-id]";
  var PANEL_ID = "mirusig-list-panel";

  var DEFAULTS = {
    enabled: true,
    mode: "hybrid", // heuristic | hybrid | llm (legacy) | model | personal
    backend: "jev", // jev | laya | chat
    jevBaseUrl: "https://api.typesafe.ai/v1",
    jevModel: "jev-latest",
    layaBaseUrl: "http://127.0.0.1:8000/v1",
    layaModel: "laya-multilingual",
    llmBaseUrl: "https://api.sakana.ai/v1",
    llmModel: "fugu-max",
    rules: { r1: true, r2: true, r3: true, r4: true, r5: true, r6: true, r7: false },
    r6Threshold: 8,
    autoHideConfidence: 0.7,
    modelHidePolicy: "review",
    borderlineBehavior: "badge", // badge | hide
    hideStyle: "bottom", // bottom | collapse | remove
    panelVerbosity: "full", // full | compact
  };

  var settings = JSON.parse(JSON.stringify(DEFAULTS));
  var modelConfigured = false, credentialError=false, modelAuthorizationFailed=false;
  var lastModelError = "";
  // id -> { el, data, heuristicVerdict, heuristicReasons, modelVerdict,
  //         verdict, reasons, collapsedRow }
  var seen = new Map();
  var userShown = new Set();
  var manualOverrides = null;
  // Local manual display state, shop blocks, and explicit preference votes.
  // manualLabels records manual hides/restores, not a quality or preference label.
  // Stable shop keys are used for active blocks; legacy display names are not applied.
  var manualLabels = Object.create(null);
  var preferenceVotes = Object.create(null);
  var showPreferenceVotes = false; // local presentation only; existing votes are retained
  var profileState=BoothFilterProfile.cleanStore(null), activeProfile=null;
  // The user's explicit strength choice controls only local rule display and
  // independent shop occupancy. Existing model/individual choices are untouched.
  var FILTER_LEVELS={mild:{label:"控えめ",r6Threshold:8,borderlineBehavior:"badge"},
    standard:{label:"標準",r6Threshold:8,borderlineBehavior:"hide"},
    strong:{label:"強め",r6Threshold:6,borderlineBehavior:"hide"}};
  function filterLevel(){
    return Object.keys(FILTER_LEVELS).find(function(k){var x=FILTER_LEVELS[k];return x.r6Threshold===settings.r6Threshold&&x.borderlineBehavior===settings.borderlineBehavior;})||"custom";
  }
  function strengthControls(){
    var current=filterLevel();
    return '<div class="mirusig-list-strength" role="group" aria-label="非表示の強さ"><span>非表示の強さ：</span>'+Object.keys(FILTER_LEVELS).map(function(k){var x=FILTER_LEVELS[k];return '<button type="button" class="mirusig-list-btn" data-act="filterStrength" data-level="'+k+'" aria-pressed="'+String(current===k)+'">'+x.label+'</button>';}).join("")+(current==="custom"?' <span>カスタム</span>':"")+ '</div>';
  }
  function writeProfiles(transform){
    chrome.storage.local.get({[BoothFilterProfile.KEY]:null},function(l){
      var next;try{next=transform(BoothFilterProfile.cleanStore(l[BoothFilterProfile.KEY]));}catch(e){lastModelError=e.message;renderPanel();return;}
      chrome.storage.local.set({[BoothFilterProfile.KEY]:next},function(){if(chrome.runtime.lastError){lastModelError="プロファイルを保存できませんでした。";renderPanel();return;}reloadSettings();});
    });
  }
  function chooseStrength(level){
    var p=FILTER_LEVELS[level]; if(!p)return;
    if(activeProfile){writeProfiles(s=>BoothFilterProfile.withStrength(s,p.r6Threshold,p.borderlineBehavior));return;}
    chrome.storage.sync.set({r6Threshold:p.r6Threshold,borderlineBehavior:p.borderlineBehavior},function(){
      if(chrome.runtime.lastError){lastModelError="非表示の強さを保存できませんでした。";renderPanel();return;}
      // Notify this page even if no storage change event fires (same values).
      reloadSettings();
    });
  }
  var modelEpoch = 0;
  var manualHidden = new Set();
  var blockedShops = Object.create(null); // legacy display-name list: retained, not applied
  var blockedShopKeys = Object.create(null);
  var occupancy = BoothSlopShopPolicy.createOccupancy(60);
  var listGeneration = BoothSlopShopPolicy.generationKey(location.href);
  var modelPending = new Map(); // id -> request token
  var modelBatches = new Map(); // immutable snapshots of pending/completed requests
  var modelRequestSerial=0, rejudgeWaiting=false, settingsReloading=false, settingsReloadRequested=false, ownClearRevisions=new Set();
  var panelListOpen = false, modelFencePending=0, modelFenceError=false;

  function extractCard(el) {
    var id = el.getAttribute("data-product-id");
    var titleEl = el.querySelector(".item-card__title-anchor--multiline");
    var shopEl = el.querySelector(".item-card__shop-name");
    var shopLink = el.querySelector(".item-card__shop-name-anchor");
    var priceEl = el.querySelector(".price");
    var catEl = el.querySelector(".item-card__category-anchor");
    return {
      id: id,
      title: (titleEl ? titleEl.textContent : "").trim().replace(/\s+/g, " "),
      shop: (shopEl ? shopEl.textContent : "").trim(),
      shopKey: BoothSlopShopPolicy.shopKey(shopLink && shopLink.getAttribute("href"), el.getAttribute("data-product-brand")),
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
          autoHideConfidence: DEFAULTS.autoHideConfidence, modelHidePolicy: DEFAULTS.modelHidePolicy,
          borderlineBehavior: DEFAULTS.borderlineBehavior,
          hideStyle: DEFAULTS.hideStyle, panelVerbosity: DEFAULTS.panelVerbosity,
        },
        function (s) {
          settings.enabled = s.enabled !== false;
          settings.mode = BoothSlopJudgment.modeFor(s);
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
          settings.autoHideConfidence = Number.isFinite(s.autoHideConfidence) && s.autoHideConfidence>=0.5 && s.autoHideConfidence<=0.95 ? s.autoHideConfidence : DEFAULTS.autoHideConfidence;
          settings.modelHidePolicy = ["review","threshold","legacy-chat"].includes(s.modelHidePolicy) ? s.modelHidePolicy : "review";
          settings.borderlineBehavior = s.borderlineBehavior || DEFAULTS.borderlineBehavior;
          settings.hideStyle = ["bottom","collapse","remove"].includes(s.hideStyle)?s.hideStyle:DEFAULTS.hideStyle;
          settings.panelVerbosity = s.panelVerbosity || DEFAULTS.panelVerbosity;
          chrome.storage.local.get(
            { userShown: [], manualOverrides: null, manualLabels: {}, blockedShops: {}, blockedShopKeys: {}, preferenceVotes: {}, showPreferenceVotes:false, [BoothFilterProfile.KEY]:null },
            function (l) {
              applyManualState(l);
              showPreferenceVotes=l.showPreferenceVotes===true;
              profileState=BoothFilterProfile.cleanStore(l[BoothFilterProfile.KEY]);activeProfile=BoothFilterProfile.active(profileState);
              if(activeProfile){settings.rules=activeProfile.rules;settings.r6Threshold=activeProfile.r6Threshold;settings.borderlineBehavior=activeProfile.borderlineBehavior;}
              credentialError=false;
              // Ordinary rule-only and unauthenticated Laya can start without
              // any credential lookup. Content never receives plaintext keys.
              if(settings.mode==="heuristic"){modelConfigured=false;resolve();return;}
              if(settings.backend==="laya"){
                modelConfigured=Boolean(settings.layaBaseUrl&&settings.layaModel);resolve();return;
              }
              chrome.runtime.sendMessage({type:"credentialStatus"},function(c){
                c=c||{error:true};credentialError=!!c.error;
                if(settings.backend==="jev")modelConfigured=Boolean(settings.jevBaseUrl&&settings.jevModel&&c.jev);
                else if(settings.backend==="chat")modelConfigured=Boolean(settings.llmBaseUrl&&settings.llmModel&&c.chat);
                else modelConfigured=false;
                resolve();
              });
            }
          );
        }
      );
    });
  }

  function applyManualState(l) {
    manualOverrides = l.manualOverrides || null;
    userShown = new Set(l.userShown || []);
    manualLabels = Object.assign(Object.create(null), l.manualLabels || {});
    blockedShops = Object.assign(Object.create(null), l.blockedShops || {});
    blockedShopKeys = Object.assign(Object.create(null), l.blockedShopKeys || {});
    preferenceVotes = Object.assign(Object.create(null), l.preferenceVotes || {});
    manualHidden = new Set();
    if(manualOverrides){
      userShown.clear();
      Object.keys(manualOverrides).forEach(function(id){
        var o=manualOverrides[id];
        if(o.kind==="manual-show")userShown.add(id);
        else if(o.kind==="manual-hide")manualHidden.add(id);
      });
    }else Object.keys(manualLabels).forEach(function (id) {
      var lb = manualLabels[id];
      if (lb && lb.verdict === "hidden" && lb.source === "manual") {manualHidden.add(id);userShown.delete(id);}
    });
  }

  // Update all open tabs from committed storage changes, including settings.
  function refreshManualState(changes, area) {
    if (area !== "local" || !(changes.userShown || changes.manualOverrides || changes.manualLabels || changes.blockedShops || changes.blockedShopKeys || changes.preferenceVotes)) return;
    var current = { userShown: Array.from(userShown), manualOverrides:manualOverrides, manualLabels: manualLabels, blockedShops: blockedShops, blockedShopKeys: blockedShopKeys, preferenceVotes: preferenceVotes };
    Object.keys(current).forEach(function (key) {
      if (changes[key]) current[key] = changes[key].newValue;
    });
    applyManualState(current);
    if (changes.userShown || changes.manualOverrides || changes.manualLabels || changes.blockedShops || changes.blockedShopKeys) processPage(true, true);
    else { seen.forEach(updateVoteButtons); renderPanel(); }
  }

  function sendManual(action) {
    chrome.runtime.sendMessage(Object.assign({ type: "manualAction" }, action), function (resp) {
      if (!resp || !resp.ok) {
        lastModelError = "手動設定の保存に失敗しました。";
        renderPanel();
      }
    });
  }

  var PREFERENCE_CHOICES = [["show", "あり", "あり"], ["hidden", "なし", "なし"]];
  function vote(item, choice) {
    if(!settings.enabled||!showPreferenceVotes)return;
    var selected=preferenceVotes[item.data.id];
    if(selected&&selected.choice===choice)sendManual({action:"clearVote",id:item.data.id});
    else sendManual({ action: "vote", choice: choice, item: item.data });
  }
  function updateVoteButtons(item) {
    var selected = preferenceVotes[item.data.id];
    [item.voteWrap, item.collapsedRow].forEach(function (parent) {
      if (!parent) return;
      parent.querySelectorAll("[data-choice]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(!!selected && selected.choice === b.getAttribute("data-choice")));
      });
    });
  }
  function makeVoteRow(item) {
    var wrap = document.createElement("div");
    wrap.className = "mirusig-list-preference";
    wrap.setAttribute("role", "group"); wrap.setAttribute("aria-label", "この商品への好み");
    PREFERENCE_CHOICES.forEach(function (pair) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = pair[1]; b.setAttribute("aria-label", pair[2]); b.title = pair[2]+"（再クリックで取り消し）";
      b.className = "mirusig-list-vote"; b.setAttribute("data-choice", pair[0]);
      b.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopPropagation(); vote(item, pair[0]); });
      wrap.appendChild(b);
    });
    return wrap;
  }
  function showVotes(item) {
    if (!item.voteWrap) {
      item.voteWrap = makeVoteRow(item);
      // Keep the native price/favorite flex row intact. Inject after that
      // row, not into it, so an extra vote group cannot shrink the like.
      var favorite = item.el.querySelector(".l-item-card-favorite");
      if (favorite) {
        var anchor=favorite,parent=favorite.parentElement;
        if(parent&&parent!==item.el&&/^(inline-)?(flex|grid)$/.test(getComputedStyle(parent).display))anchor=parent;
        anchor.insertAdjacentElement("afterend",item.voteWrap);
      } else item.el.appendChild(item.voteWrap);
    }
    updateVoteButtons(item);
  }
  function removeVotes(item) { if (item.voteWrap) { item.voteWrap.remove(); item.voteWrap = null; } }
  function syncCollapsedVotes(item){
    if(!item.collapsedRow)return;
    var row=item.collapsedRow.querySelector(".mirusig-list-preference");
    if(settings.enabled&&showPreferenceVotes){if(!row)item.collapsedRow.appendChild(makeVoteRow(item));updateVoteButtons(item);}
    else if(row)row.remove();
  }
  function refreshVoteVisibility(){
    seen.forEach(function(item){
      if(settings.enabled&&showPreferenceVotes&&!item.el.classList.contains("mirusig-list-hidden"))showVotes(item);
      else removeVotes(item);
      syncCollapsedVotes(item);
    });
    renderPanel();
  }
  function digitless(title) {
    return (title || "").replace(/\d+/g, "#");
  }

  // Attach whole-page counts to every item's data: R1/R5/R6 and the model's
  // page-context sentence all need the full page, not one batch.
  function computePageContext() {
    var shopCounts = Object.create(null), digitlessCounts = Object.create(null);
    seen.forEach(function(item) {
      var d=item.data, shop=d.shopKey; if(!shop)return;
      shopCounts[shop]=(shopCounts[shop]||0)+1;
      digitlessCounts[shop]=digitlessCounts[shop]||Object.create(null);
      var key=digitless(d.title);
      digitlessCounts[shop][key]=(digitlessCounts[shop][key]||0)+1;
    });
    seen.forEach(function(item) {
      var d=item.data, shop=d.shopKey;
      d.pageShopCount=shop ? (shopCounts[shop]||0) : 0;
      d.pageSameTitleCount=shop ? ((digitlessCounts[shop]||{})[digitless(d.title)]||0) : 0;
    });
  }

  // Translate stored explicit state and separate evidence into one policy input.
  // Latest explicit actions are already serialized and mutually exclusive.
  function judgmentInput(item) {
    var id = item.data.id;
    var profile=BoothFilterProfile.evaluate(activeProfile,item.data);
    return {
      enabled: settings.enabled,
      mode: settings.mode,
      modelConfigured: modelConfigured,
      modelFailed: !!item.failedToken || (modelAuthorizationFailed && !modelPending.has(id)),
      override: userShown.has(id) ? "manual-show" : manualHidden.has(id) ? "manual-hide" : "none",
      shopBlocked: Boolean(item.data.shopKey && blockedShopKeys[item.data.shopKey]),
      shopBlockedReason: "ショップをブロック中：" + item.data.shop,
      profileHidden:profile.hidden,profileReasons:profile.reasons,
      burst: Boolean(item.burst),
      burstReasons: item.burstReasons,
      rule: {verdict:item.heuristicVerdict,reasons:item.heuristicReasons},
      model: item.modelVerdict,
      modelPending: modelPending.has(id),
      modelHidePolicy: settings.modelHidePolicy,
      autoHideConfidence: settings.autoHideConfidence,
      borderlineBehavior: settings.borderlineBehavior
    };
  }

  function effectiveVerdict(item) {
    return BoothSlopJudgment.resolveDisplay(judgmentInput(item));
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
    item.modelApplied = eff.source==="model";
    item.reasons = eff.reasons;
    if(eff.source==="model" && eff.verdict!=="show"){
      var model=item.modelVerdict;
      if(!model.gated && !model.reason)item.reasons[0]="会話型API　"+item.reasons[0];
      if(model.gated){
        var note=Number.isFinite(model.confidence)?"確信度は参考値です":"確信度は不明です";
        if(model.verdict==="hidden" && settings.modelHidePolicy==="threshold"){
          note+="。自動非表示は "+settings.autoHideConfidence.toFixed(2)+" 以上";
        }
        item.reasons.push(note);
      }
      if(item.heuristicReasons.length)item.reasons.push("ルールで確認した特徴（モデルの根拠とは別）　"+item.heuristicReasons.join(" / "));
    }
    if (eff.verdict === "hidden") {
      hideCard(item);
    } else {
      showCard(item);
      if (eff.verdict === "borderline") markBorderline(item);
    }
  }

  function collapseCard(item) {
    item.el.classList.add("mirusig-list-collapsed");
    if (!item.collapsedRow) {
      var row = document.createElement("div");
      row.className = "mirusig-list-collapsed-row";
      var label = document.createElement("span");
      label.className = "mirusig-list-collapsed-label";
      row.appendChild(label);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mirusig-list-btn";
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
    var labelEl = item.collapsedRow.querySelector(".mirusig-list-collapsed-label");
    labelEl.textContent =
      "非表示： " + (item.reasons[0] || "一覧整理の判定") + " — 「" + item.data.title + "」";
    labelEl.title = (item.reasons || []).join("\n");
    syncCollapsedVotes(item);
  }

  function removeCollapsedRow(item) {
    if (item.collapsedRow) {
      item.collapsedRow.remove();
      item.collapsedRow = null;
    }
    item.el.classList.remove("mirusig-list-collapsed");
  }

  function hideCard(item) {
    removeVotes(item);
    if (settings.hideStyle === "remove" || settings.hideStyle === "bottom") {
      item.el.style.display = "none";
      removeCollapsedRow(item);
    } else {
      item.el.style.display = "";
      collapseCard(item);
    }
    item.el.classList.add("mirusig-list-hidden");
    var badge = item.el.querySelector(".mirusig-list-badge");
    if (badge) badge.remove();
  }

  function showCard(item) {
    item.el.style.display = "";
    item.el.classList.remove("mirusig-list-hidden");
    removeCollapsedRow(item);
    // A shown card carries no badge: drop a stale "要確認" badge left over
    // from an earlier borderline verdict (v0.2.1).
    var badge = item.el.querySelector(".mirusig-list-badge");
    if (badge && item.verdict!=="borderline") badge.remove();
    // Manual-hide buttons live on shown cards only, and only while the
    // filter is on (OFF = natural page, no buttons — v0.3.0). A collapsed
    // card hides its children by CSS, so no separate removal is needed
    // for hidden cards; restoring one re-attaches the buttons here.
    if (settings.enabled) attachHideButtons(item); else removeHideButtons(item);
    if(settings.enabled&&showPreferenceVotes)showVotes(item); else removeVotes(item);
  }

  // v0.3.0: the per-card "隠す" / "このショップを隠す" buttons. They are
  // appended once per card (guarded by item.hideBtn) and removed when the
  // filter is off or the card node is replaced (rebind resets hideBtn).
  function attachHideButtons(item) {
    if (item.hideBtn) return;
    var wrap = document.createElement("div");
    wrap.className = "mirusig-list-manual";
    var hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.className = "mirusig-list-hide-btn";
    hideBtn.textContent = "隠す";
    hideBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      manualHideItem(item.data.id);
    });
    wrap.appendChild(hideBtn);
    var shopBtn = document.createElement("button");
    shopBtn.type = "button";
    shopBtn.className = "mirusig-list-hide-btn";
    shopBtn.textContent = "このショップを隠す";
    shopBtn.disabled = !item.data.shopKey;
    if (shopBtn.disabled) shopBtn.title = "ショップの情報が取得できません";
    shopBtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      blockShop(item.data);
    });
    wrap.appendChild(shopBtn);
    item.el.appendChild(wrap);
    item.hideBtn = wrap;
  }

  function removeHideButtons(item) {
    if (item.hideBtn) {
      item.hideBtn.remove();
      item.hideBtn = null;
    }
  }

  function escAttr(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  }

  function markBorderline(item) {
    var badge=item.el.querySelector(".mirusig-list-badge");
    if(!badge){
      badge=document.createElement("details");
      badge.className="mirusig-list-badge";
      var summary=document.createElement("summary");
      summary.textContent="要確認";
      badge.append(summary,document.createElement("div"));
      var title=item.el.querySelector(".item-card__title,.item-card__title-anchor--multiline");
      if(title && item.el.contains(title.closest("a")||title))(title.closest("a")||title).after(badge);
      else item.el.appendChild(badge);
    }
    var reason=item.reasons.join("\n");
    if(badge.lastChild.textContent!==reason)badge.lastChild.textContent=reason;
  }

  function restoreItem(id) {
    var item=seen.get(id);
    if(item)sendManual({ action: "restore", id: id, shopKey:item.data.shopKey });
  }

  function manualHideItem(id) {
    if (seen.has(id)) sendManual({ action: "hide", id: id });
  }

  function blockShop(data) {
    if (!data || !BoothSlopShopPolicy.isShopKey(data.shopKey)) return;
    var ids = [];
    seen.forEach(function (item) {
      if (item.data.shopKey === data.shopKey && item.verdict !== "hidden") ids.push(item.data.id);
    });
    sendManual({ action:"block", shopKey:data.shopKey, shopName:data.shop, ids:ids });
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
    findListContainer().querySelectorAll(CARD_SEL).forEach(function (el) {
      if(el.closest("#mirusig-list-hidden-section,#"+PANEL_ID))return;
      var data = extractCard(el);
      if (!data.id || !data.title) return;
      var existing = seen.get(data.id);
      if (existing) {
        if (["shopKey","shop","title","price","category"].some(function(key){return existing.data[key]!==data[key];})) {
          existing.data=data; fresh.push(data);
          removeHideButtons(existing);
        }
        if (existing.el !== el) {
          // Same product, new DOM node (BOOTH replaced the card): rebind
          // and re-apply the stored verdict to the new element.
          existing.el = el;
          existing.collapsedRow = null;
          existing.hideBtn = null;
          existing.voteWrap = null;
          refreshItem(existing);
        }
        return;
      }
      seen.set(data.id, {
        el: el, data: data,
        heuristicVerdict: "show", heuristicReasons: [], burst: false, burstReasons: [],
        modelVerdict: null, verdict: "show", reasons: [],
        collapsedRow: null, hideBtn: null, voteWrap: null,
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
    // Count new distinct products in a rolling 60-card window. Once the
    // threshold is reached, latch that shop only for this list generation.
    occupancy.observe(listGeneration+"|"+(activeProfile?activeProfile.name:""), all, settings.r6Threshold);
    verdicts.forEach(function (v, i) {
      var item = seen.get(v.id);
      if (!item) return;
      item.heuristicVerdict = v.verdict;
      item.heuristicReasons = v.reasons || [];
      item.burst = Boolean(settings.rules.r6 && occupancy.isSuppressed(item.data.shopKey));
      item.burstReasons = item.burst ? ["R6 同じショップの連投：直近60商品以内に" + occupancy.triggerCount(item.data.shopKey) + "件"] : [];
      refreshItem(item);
    });
  }

  // The input fingerprint covers the facts sent to the model, including
  // page-dependent counts. Keep request snapshots immutable even when
  // computePageContext mutates the live card object.
  function modelInputKey(d){
    return JSON.stringify([d.id,d.title,d.shop,d.shopKey,d.price,d.category,d.pageShopCount,d.pageSameTitleCount]);
  }
  function batchCurrent(rec){
    if(rec.generation!==listGeneration)return false;
    return rec.input.every(function(d){
      var item=seen.get(d.id);
      return !!item&&modelInputKey(item.data)===d.key;
    });
  }
  function dropBatch(rec){
    modelBatches.delete(rec.token);
    rec.input.forEach(function(d){
      if(modelPending.get(d.id)===rec.token)modelPending.delete(d.id);
      var item=seen.get(d.id);
      if(item&&item.failedToken===rec.token)item.failedToken=null;
      if(item&&item.modelVerdict&&item.modelVerdict.batchToken===rec.token)item.modelVerdict=null;
    });
  }
  function validateBatches(){
    modelBatches.forEach(function(rec){if(!batchCurrent(rec))dropBatch(rec);});
  }
  function cancelPending(){
    modelEpoch++;
    modelBatches.forEach(function(rec){if(rec.pending)dropBatch(rec);});
    modelPending.clear();
  }
  function resetModels(){
    modelAuthorizationFailed=false;
    lastModelError="";
    modelEpoch++;
    modelPending.clear();modelBatches.clear();
    seen.forEach(function(item){item.modelVerdict=null;item.failedToken=null;});
  }
  function requestModel(items) {
    if (!items.length) return;
    var batch=items.map(function(d){return Object.assign({},d);});
    var rec={token:++modelRequestSerial,epoch:modelEpoch,generation:listGeneration,backend:settings.backend,
      input:batch.map(function(d){return {id:d.id,key:modelInputKey(d)};}),pending:true};
    modelBatches.set(rec.token,rec);
    batch.forEach(function(d){modelPending.set(d.id,rec.token);});
    chrome.runtime.sendMessage(
      {type:"judgeModel",items:batch},
      function(resp){
        // A synchronous page pass observes mutations made before the
        // debounced observer ran. It may invalidate this exact request.
        if(rec.epoch!==modelEpoch||!modelBatches.has(rec.token)||!settings.enabled)return;
        processPage(false);
        if(rec.epoch!==modelEpoch||!modelBatches.has(rec.token)||!batchCurrent(rec)){
          if(settings.enabled)processPage(true);
          return;
        }
        rec.pending=false;
        rec.input.forEach(function(d){if(modelPending.get(d.id)===rec.token)modelPending.delete(d.id);});
        if(!resp)resp={verdicts:[],error:"モデルからの応答がありませんでした"};
        if(resp.stale){dropBatch(rec);renderPanel();schedulePagePass();return;}
        if([resp.error].concat(resp.errors||[]).some(function(e){return /HTTP (401|403)\b/.test(String(e||""));})){
          modelAuthorizationFailed=true;
          lastModelError="認証に失敗しました。設定を確認して再判定してください。";
        } else rec.error=resp.error || (resp.errors||[]).join(" / ");
        var allowed=new Set(rec.input.map(function(d){return d.id;}));
        withCatalogAnchor(function(){
          (resp.verdicts||[]).forEach(function(v){
            var item=seen.get(String(v.id));
            if(!item||!allowed.has(String(v.id))||userShown.has(String(v.id)))return;
            if(["hidden","borderline","show"].indexOf(v.verdict)===-1)return;
            item.modelVerdict={verdict:v.verdict,confidence:typeof v.confidence==="number"?v.confidence:null,
              reason:v.reason||"",gated:rec.backend!=="chat",batchToken:rec.token};
            allowed.delete(String(v.id));
            refreshItem(item);
          });
          allowed.forEach(function(id){
            var item=seen.get(id);
            if(item){item.failedToken=rec.token;refreshItem(item);}
          });
          if(modelAuthorizationFailed)seen.forEach(refreshItem);
          renderPanel();
        });
      }
    );
  }
  function rejudgeModels(){
    if(rejudgeWaiting || !settings.enabled || !modelConfigured)return;
    rejudgeWaiting=true;resetModels();processPage(false,true);
    chrome.runtime.sendMessage({type:"clearCache"},function(resp){
      rejudgeWaiting=false;
      if(!resp||!resp.ok){lastModelError="キャッシュを削除できませんでした。";renderPanel();return;}
      modelFenceError=false;
      if(resp.revision){ownClearRevisions.add(resp.revision);if(ownClearRevisions.size>32)ownClearRevisions.delete(ownClearRevisions.values().next().value);}
      processPage(true,true);
    });
  }

  // Preserve the user's visible product, not absolute scrollY, during a
  // synchronous filter batch. Native scroll anchoring may already compensate;
  // measure the residual after layout and correct only if a card survives.
  function withCatalogAnchor(work){
    if(settings.hideStyle!=="bottom"||!settings.enabled||window.scrollY<=0)return work();
    var candidates=[];
    seen.forEach(function(item){
      if(!item.el.isConnected||item.el.style.display==="none")return;
      var r=item.el.getBoundingClientRect();
      if(r.height>0&&r.bottom>0&&r.top<window.innerHeight)candidates.push({el:item.el,top:r.top});
    });
    candidates.sort(function(a,b){return Math.abs(a.top)-Math.abs(b.top);});
    var result=work();
    for(var i=0;i<candidates.length;i++){
      var a=candidates[i];
      if(!a.el.isConnected||a.el.style.display==="none")continue;
      var r=a.el.getBoundingClientRect();
      if(r.height<=0)continue;
      var delta=r.top-a.top;
      if(Math.abs(delta)>1)window.scrollBy({top:delta,left:0,behavior:"instant"});
      break;
    }
    return result;
  }

  function processPage(llmPass, forceRefresh) {
    return withCatalogAnchor(function(){return processPageCore(llmPass,forceRefresh);});
  }
  function processPageCore(llmPass, forceRefresh) {
    var nextGeneration = BoothSlopShopPolicy.generationKey(location.href);
    if (nextGeneration !== listGeneration) {
      listGeneration = nextGeneration; forceRefresh = true;
      resetModels();
      seen.forEach(function(item){item.burst=false;item.burstReasons=[];});
    }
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
      validateBatches();
      judgeHeuristicAll();
    }
    if (!llmPass || rejudgeWaiting || modelFencePending || modelFenceError || settingsReloading || !modelConfigured || modelAuthorizationFailed || settings.mode === "heuristic") {
      renderPanel();
      return;
    }
    // The pure routing policy excludes manually decided or occupied-shop
    // cards and reuses valid model results when they become eligible again.
    var toJudge = [];
    seen.forEach(function (item) {
      if (BoothSlopJudgment.shouldRequestModel(judgmentInput(item))) toJudge.push(item.data);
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
      // v0.2.2: force a full re-judge on re-enable — processPage only
      // re-judges on fresh cards, a changed card set, or forceRefresh,
      // so without this the page would stay unfiltered after OFF -> ON
      // until a new card appeared, including items hidden by hand (v0.3.0).
      processPage(true, true);
    } else {
      cancelPending();
      // The page epoch alone cannot fence a shared worker flight. Keep model
      // requests paused until the worker acknowledges the OFF transition.
      if(modelConfigured&&settings.mode!=="heuristic"){
        modelFencePending++;
        chrome.runtime.sendMessage({type:"invalidateModelFlights"},function(resp){
          modelFencePending--;
          modelFenceError=!resp||!resp.ok;
          if(modelFenceError){lastModelError="モデル判定を止められたか確認できませんでした。再判定してください。";renderPanel();return;}
          if(settings.enabled)processPage(true,true);
        });
      }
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
    var borderline = 0, failed = 0, completed=0, errors=new Set();
    seen.forEach(function (item) {
      if (item.verdict === "hidden") hidden++;
      if (item.verdict === "borderline") borderline++;
      if(settings.enabled && item.modelApplied && item.modelVerdict)completed++;
      if (item.failedToken || modelAuthorizationFailed) {
        var input=judgmentInput(item);
        input.modelFailed=false;
        if(BoothSlopJudgment.shouldRequestModel(input)){
          failed++;
          var batch=modelBatches.get(item.failedToken);
          if(batch && batch.error)errors.add(batch.error);
        }
      }
    });
    return { total: seen.size, hidden: hidden, borderline: borderline, failed:failed, completed:completed, errors:Array.from(errors) };
  }

  function backendLabel() {
    if (settings.backend === "jev") return "Jev";
    if (settings.backend === "laya") return /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(settings.layaBaseUrl)?"Laya（ローカル）":"Laya（外部接続）";
    if (settings.backend === "chat") return "会話型API";
    return "ルールのみ";
  }

  function ensurePanel() {
    var panel=document.getElementById(PANEL_ID),created=!panel;
    if(created){panel=document.createElement("div");panel.id=PANEL_ID;}
    var list=findListContainer(),docked=list!==document.body&&!!list.parentElement;
    panel.classList.toggle("mirusig-list-docked",docked);
    panel.hidden=!docked;
    if(docked){
      if(panel.nextElementSibling!==list)list.parentElement.insertBefore(panel,list);
    }else if(panel.parentElement!==document.body)document.body.appendChild(panel);
    return {panel:panel,created:created};
  }

  // The native catalog retains its original card nodes and order. The
  // archive contains only our separate summaries, outside the observed
  // list, so in-flow cards pack without fake/reinserted native listings.
  // Thumbnails only use URLs already present on the same native BOOTH card.
  // Never fetch a product detail page or use a different host/item.
  function archiveThumbnailURL(item){
    if(!item?.el||!item.data?.id)return null;
    var holder=item.el.querySelector(".item-card__thumbnail-image");
    var img=item.el.querySelector(".item-card__thumbnail img");
    var candidates=[holder?.getAttribute("data-original"),img?.currentSrc,img?.getAttribute("data-original"),img?.getAttribute("data-src"),img?.getAttribute("src")];
    for(var raw of candidates){
      if(!raw)continue;
      try{
        var u=new URL(raw);
        if(u.protocol==="https:"&&u.hostname==="booth.pximg.net"&&!u.port&&!u.username&&!u.password&&u.pathname.split("/").some(function(v,i,parts){return v==="i"&&parts[i+1]===item.data.id;}))return u.href;
      }catch(_){}
    }
    return null;
  }
  function renderMiniThumbs(container,open){
    container.querySelectorAll("[data-mirusig-item-id]").forEach(function(row){
      var old=row.querySelector(".mirusig-mini-thumb"),src=open?archiveThumbnailURL(seen.get(row.dataset.mirusigItemId)):null;
      if(old&&old.getAttribute("src")===src)return;
      if(old)old.remove();row.classList.remove("mirusig-has-mini-thumb");
      if(!src||row.dataset.thumbFailed===src)return;
      var img=document.createElement("img");img.className="mirusig-mini-thumb";img.alt="";img.width=80;img.height=80;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.setAttribute("fetchpriority","low");
      row.classList.add("mirusig-has-mini-thumb");
      img.addEventListener("error",function(){img.remove();row.dataset.thumbFailed=src;row.classList.remove("mirusig-has-mini-thumb");},{once:true});
      img.src=src;row.prepend(img);
    });
  }
  var archiveSignature=null;
  function removeArchive(){
    var archive=document.getElementById("mirusig-list-hidden-section");
    if(archive){archive.hidden=true;renderMiniThumbs(archive,false);}
    archiveSignature=null;
  }
  function renderHiddenSection(items){
    if(settings.hideStyle!=="bottom"||!settings.enabled||!items.length){removeArchive();return;}
    var list=findListContainer();
    if(list===document.body||!list.parentElement){removeArchive();return;}
    var archive=document.getElementById("mirusig-list-hidden-section"),created=!archive;
    if(created){
      archive=document.createElement("details");
      archive.id="mirusig-list-hidden-section";
      archive.addEventListener("toggle",function(){renderMiniThumbs(archive,archive.open&&!archive.hidden);});
      archive.appendChild(document.createElement("summary"));
      var rows=document.createElement("div");rows.className="mirusig-list-archive-rows";archive.appendChild(rows);
    }
    if(archive.previousElementSibling!==list)list.insertAdjacentElement("afterend",archive);
    archive.hidden=false;
    var sig=JSON.stringify([showPreferenceVotes,items.map(function(item){return [item.data.id,item.data.title,item.data.shop,item.reasons,(preferenceVotes[item.data.id]||{}).choice,archiveThumbnailURL(item)];})]);
    if(!created&&sig===archiveSignature)return;
    archiveSignature=sig;
    archive.querySelector("summary").textContent="非表示の商品（"+items.length+"件）";
    var rows=archive.querySelector(".mirusig-list-archive-rows"),frag=document.createDocumentFragment();
    items.forEach(function(item){
      var row=document.createElement("div");row.className="mirusig-list-archive-row";row.dataset.mirusigItemId=item.data.id;var desc=document.createElement("div");desc.className="mirusig-mini-desc";
      var name=document.createElement("a");name.href="https://booth.pm/ja/items/"+encodeURIComponent(item.data.id);name.target="_blank";name.rel="noopener";name.textContent=item.data.title;
      var why=document.createElement("p");why.className="mirusig-list-archive-reason";why.textContent=(item.reasons||[]).join(" / ");
      var b=document.createElement("button");b.type="button";b.className="mirusig-list-btn";b.setAttribute("data-act","unhide");b.setAttribute("data-id",item.data.id);b.textContent="戻す";
      var actions=document.createElement("div");actions.className="mirusig-mini-actions";actions.append(b);
      if(showPreferenceVotes){var votes=makeVoteRow(item);votes.querySelectorAll("[data-choice]").forEach(function(btn){btn.setAttribute("aria-pressed",String((preferenceVotes[item.data.id]||{}).choice===btn.getAttribute("data-choice")));});actions.append(votes);}
      desc.append(name,why,actions);row.append(desc);frag.appendChild(row);
    });
    rows.replaceChildren(frag);bindPanel(rows);renderMiniThumbs(archive,archive.open);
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
      removeArchive();
      var offSig = JSON.stringify(["off", settings.enabled]);
      if (!found.created && offSig === lastPanelSignature) return;
      lastPanelSignature = offSig;
      panel.innerHTML =
        '<div class="mirusig-list-head"><span>ミルシグ for BOOTH</span>' +
        '<button class="mirusig-list-btn" data-act="toggle">OFF → ON</button></div>' +
        '<div class="mirusig-list-sub">一覧整理はオフです。</div>';
      bindPanel(panel);
      return;
    }
    var hiddenItems = [];
    seen.forEach(function (item) {
      if (item.verdict === "hidden") {
        hiddenItems.push(item);
      }
    });
    renderHiddenSection(hiddenItems);
    var message=[lastModelError].concat(c.errors).filter(Boolean).join(" / ");
    var signature = JSON.stringify([
      settings.hideStyle,settings.r6Threshold,settings.borderlineBehavior,profileState.active,profileState.profiles.map(p=>p.name),c.total, c.hidden, c.borderline, c.failed, c.completed, modelPending.size, rejudgeWaiting, backendLabel(),
      settings.mode, settings.backend, modelConfigured, credentialError, modelAuthorizationFailed, message,
      panelListOpen, settings.panelVerbosity, showPreferenceVotes, userShown.size,
      Object.keys(blockedShopKeys).sort().join(","), Object.keys(blockedShops).length, manualHidden.size,
      Object.values(preferenceVotes).filter(function(v){return v&&(v.choice==="show"||v.choice==="hidden");}).length,
      hiddenItems.map(function (item) {
        return item.data.id + "=" + (item.reasons || []).join("|") + "|" + (preferenceVotes[item.data.id] || {}).choice + "|" + (archiveThumbnailURL(item)||"");
      }).join(","),
    ]);
    if (!found.created && signature === lastPanelSignature) return;
    lastPanelSignature = signature;
    var listHtml = "";
    if (settings.hideStyle!=="bottom" && panelListOpen && hiddenItems.length) {
      listHtml =
        '<div class="mirusig-list-list">' +
        hiddenItems
          .map(function (item) {
            var title = item.data.title.replace(/</g, "&lt;");
            var reason = settings.panelVerbosity === "compact" ? "" :
              '<div class="mirusig-list-why">' + (item.reasons || [])
                .map(function (r) { return r.replace(/</g, "&lt;"); })
                .join("<br>") + "</div>";
            return (
              '<div class="mirusig-list-row" data-mirusig-item-id="'+escAttr(item.data.id)+'"><div class="mirusig-mini-desc">' +
              '<a href="https://booth.pm/ja/items/' + item.data.id + '" target="_blank" rel="noopener">' + title + "</a>" +
              reason +
              '<button class="mirusig-list-btn" data-act="unhide" data-id="' + item.data.id + '">戻す</button>' +
              (item.data.shopKey ? ' <button class="mirusig-list-btn" data-act="blockShop" data-id="' + escAttr(item.data.id) + '">このショップを隠す</button>' : '') +
              (showPreferenceVotes ? '<div class="mirusig-list-preference" role="group" aria-label="この商品への好み">' + PREFERENCE_CHOICES.map(function (pair) {
                return '<button class="mirusig-list-vote" data-act="vote" data-id="' + escAttr(item.data.id) + '" data-choice="' + pair[0] + '" aria-label="' + escAttr(pair[2]) + '" title="' + escAttr(pair[2]+"（再クリックで取り消し）") + '" aria-pressed="' + String((preferenceVotes[item.data.id] || {}).choice === pair[0]) + '">' + pair[1] + '</button>';
              }).join("") + '</div>' : "") +
              "</div></div>"
            );
          })
          .join("") +
        "</div>";
    }
    var modeNote = settings.mode === "heuristic" || (!modelConfigured&&!credentialError&&!modelAuthorizationFailed)
      ? "（基本の一覧整理）"
      : "（" + (BoothSlopJudgment.modeLabel(settings.mode)) + "・" + backendLabel() + (modelAuthorizationFailed ? "：認証エラー（判定済みの商品は維持）" : modelConfigured ? "" : credentialError ? "：認証情報を確認（ルール判定を使っています）" : "：未設定（ルール判定を使っています）") + "）";
    var blockedCount = Object.keys(blockedShopKeys).length;
    panel.innerHTML =
      '<div class="mirusig-list-head"><span>ミルシグ for BOOTH</span>' +
      '<button class="mirusig-list-btn" data-act="toggle">ON → OFF</button></div>' +
      '<div class="mirusig-list-sub">' +
      c.total + "件中 " + c.hidden + "件非表示・" + c.borderline + "件要確認" + modeNote +
      (rejudgeWaiting ? "<br>再判定を準備中…" : "") +
      (c.completed ? "<br>判定済み "+c.completed+"件" : "") +
      (modelPending.size ? (c.completed?"・":"<br>")+"判定中 "+modelPending.size+"件" : "") +
      (c.failed ? "<br>判定不能 "+c.failed+"件（該当分はルール判定）" : "") +
      (blockedCount ? "・ブロック中のショップ " + blockedCount + "件" : "") +
      (Object.keys(blockedShops).length ? "・旧表示名の登録 " + Object.keys(blockedShops).length + "件（使っていません・設定で確認）" : "") +
      (message
        ? '<br><span class="mirusig-list-err">' + message.replace(/</g, "&lt;") + "</span>" +
          ' <button class="mirusig-list-btn" data-act="dismissError">閉じる</button>'
        : "") +
      "</div>" +
      '<label class="mirusig-list-profile-label">閲覧目的： <select id="mirusig-list-profile-select" aria-label="フィルタープロファイル"></select></label>' + strengthControls() +
      (showPreferenceVotes ? '<div class="mirusig-list-sub">好みの投票 ' + Object.values(preferenceVotes).filter(function(v){return v&&(v.choice==="show"||v.choice==="hidden");}).length + '件 ' +
      '<button type="button" class="mirusig-list-btn" data-act="openVoteData">投票の保存・管理</button></div>' : "") +
      (c.hidden
        ? '<button class="mirusig-list-btn" data-act="list">' +
          (settings.hideStyle==="bottom"?"非表示一覧へ（"+c.hidden+"件）":panelListOpen ? "非表示を閉じる" : "非表示を見る（" + c.hidden + "件）") +
          "</button>"
        : "") +
      (modelConfigured && settings.mode !== "heuristic"
        ? ' <button class="mirusig-list-btn" data-act="rejudge" '+(rejudgeWaiting?'disabled':'')+'>モデルで再判定（対象すべて）</button>'
        : "") +
      (userShown.size
        ? ' <button class="mirusig-list-btn" data-act="clearShown">戻したものをすべて取り消す（' + userShown.size + "件）</button>"
        : "") +
      listHtml;
    bindPanel(panel);renderMiniThumbs(panel,panelListOpen&&settings.hideStyle!=="bottom");
  }

  function bindPanel(panel) {
    var choice=panel.querySelector("#mirusig-list-profile-select");
    if(choice){for(const [v,t] of [["","普段用（今の設定）"],...profileState.profiles.map(p=>[p.name,p.name])]){var o=document.createElement("option");o.value=v;o.textContent=t;choice.append(o);}choice.value=profileState.active;choice.addEventListener("change",()=>{const n=choice.value;writeProfiles(s=>BoothFilterProfile.select(s,n));});}
    panel.querySelectorAll("[data-act]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-act");
        if (act === "toggle") {
          setEnabledState(!settings.enabled);
        } else if (act === "list") {
          if(settings.hideStyle==="bottom"){
            var archive=document.getElementById("mirusig-list-hidden-section");
            if(archive){archive.open=true;archive.scrollIntoView({block:"start"});archive.querySelector("summary").focus();}
          }else{panelListOpen = !panelListOpen;renderPanel();}
        } else if (act === "unhide") {
          restoreItem(btn.getAttribute("data-id"));
        } else if (act === "vote") {
          var item = seen.get(btn.getAttribute("data-id"));
          if (item) vote(item, btn.getAttribute("data-choice"));
        } else if (act === "filterStrength") {
          chooseStrength(btn.getAttribute("data-level"));
        } else if (act === "openVoteData") {
          chrome.runtime.sendMessage({type:"openVoteData"},function(r){if(!r||!r.ok){lastModelError="拡張機能の設定から投票データを開いてください。";renderPanel();}});
        } else if (act === "blockShop") {
          var selectedShopCard = seen.get(btn.getAttribute("data-id"));
          if (selectedShopCard) blockShop(selectedShopCard.data);
        } else if (act === "dismissError") {
          lastModelError = "";
          modelBatches.forEach(function(batch){batch.error="";});
          renderPanel();
        } else if (act === "clearShown") {
          // Forget all restores: the items are judged again on the next
          // processPage and hidden again if they still qualify.
          // (v0.2.2: force the re-judge now, not on the next new card.)
          sendManual({ action: "clearShown" });
        } else if (act === "rejudge") {
          rejudgeModels();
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
    if(observedTarget && observedTarget!==document.body && observedTarget.isConnected)return observedTarget;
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
    var target=m.target && (m.target.nodeType===1?m.target:m.target.parentElement);
    var fields=".item-card__title-anchor--multiline,.item-card__shop-name,.price,.item-card__category-anchor,.item-card__thumbnail";
    if(target&&target.closest&&target.closest(CARD_SEL)){
      if(m.type==="attributes"&&(target.matches(CARD_SEL)||target.matches(".item-card__shop-name-anchor")))return true;
      if(target.closest(fields))return true;
    }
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
  var replacementObserver = null;
  var observedTarget = null;
  var observeTimer = null;

  function onMutations(mutations) {
    if (!settings.enabled) return;
    var relevant = false;
    for (var i = 0; i < mutations.length; i++) {
      if (mutationTouchesCards(mutations[i])) { relevant = true; break; }
    }
    if (!relevant) return;
    schedulePagePass();
  }

  function schedulePagePass() {
    if (!settings.enabled || observeTimer) return;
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
    observer.observe(target, { childList: true, subtree: true, characterData:true, attributes:true, attributeFilter:["data-product-id","data-product-brand","href","data-original","data-src","src","srcset"] });
    observedTarget = target;
  }

  function observe() {
    ensureObserver();
    // The narrow list observer cannot see a parent replacing its target.
    // One O(1) connectivity check per body mutation batch is sufficient;
    // it does not scan unrelated DOM or the extension's own badges.
    if (!replacementObserver) {
      replacementObserver = new MutationObserver(function () {
        if (observedTarget && !observedTarget.isConnected) schedulePagePass();
      });
      replacementObserver.observe(document.body, {childList:true,subtree:true});
    }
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
        modeLabel: BoothSlopJudgment.modeLabel(settings.mode),
        pending:modelPending.size,completed:c.completed,failed:c.failed,backendLabel:backendLabel(),
        backend: settings.backend,
        modelConfigured: modelConfigured,
        manualLabels: Object.keys(manualLabels).length,
        blockedShops: Object.keys(blockedShopKeys).length,
      });
    } else if (msg.type === "rejudgeModel") {
      rejudgeModels();
      sendResponse({ ok: true });
    } else if (msg.type === "setEnabled") {
      setEnabledState(!!msg.enabled);
      sendResponse({ ok: true });
    }
    return true;
  });

  // ---- init ----

  function relevantChange(changes,keys){
    return keys.some(function(k){return changes[k]&&JSON.stringify(changes[k].oldValue)!==JSON.stringify(changes[k].newValue);});
  }
  function reloadSettings(){
    settingsReloadRequested=true;
    if(settingsReloading)return;
    settingsReloading=true;
    function next(){
      settingsReloadRequested=false;
      loadSettings().then(function(){
        if(settingsReloadRequested){next();return;}
        settingsReloading=false;
        if(!settings.enabled)seen.forEach(refreshItem);
        processPage(true,true);
      });
    }
    next();
  }
  loadSettings().then(function () {
    if (chrome.storage.onChanged) chrome.storage.onChanged.addListener(function (changes, area) {
      var configChanged=area==="sync"&&relevantChange(changes,["mode","backend","jevBaseUrl","jevModel","layaBaseUrl","layaModel","llmBaseUrl","llmModel"]);
      var credentialChanged=area==="local"&&relevantChange(changes,["credentialStatusRevision"]);
      var visualChanged=area==="sync"&&relevantChange(changes,["rules","r6Threshold","borderlineBehavior","hideStyle","panelVerbosity","autoHideConfidence","modelHidePolicy"]);
      visualChanged=visualChanged||(area==="local"&&relevantChange(changes,[BoothFilterProfile.KEY]));
      var enabledChanged=area==="sync"&&changes.enabled&&Boolean(changes.enabled.newValue)!==settings.enabled;
      if(configChanged||credentialChanged)resetModels();
      if(enabledChanged){settings.enabled=changes.enabled.newValue!==false;if(!settings.enabled){cancelPending();seen.forEach(refreshItem);}}
      if(configChanged||credentialChanged||visualChanged||enabledChanged)reloadSettings();
      if(area==="local"&&changes.verdictCacheRevision){
        var revision=changes.verdictCacheRevision.newValue;
        if(!revision||revision.reason!=="config"){if(!revision||!ownClearRevisions.has(revision.id)){resetModels();processPage(false,true);}}
      }
      if(area==="local"&&changes.showPreferenceVotes){showPreferenceVotes=changes.showPreferenceVotes.newValue===true;refreshVoteVisibility();}
      refreshManualState(changes, area);
    });
    processPage(true);
    observe();
    window.addEventListener("popstate", function(){setTimeout(function(){processPage(true,true);},400);});
    // Re-run once after load in case cards render late. processPage
    // itself gates on settings.enabled, so this is a no-op while off.
    setTimeout(function () { processPage(true); }, 1500);
  });
})();
