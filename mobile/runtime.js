(async function () {
  "use strict";
  const P=BoothSlopShopPolicy, J=BoothSlopJudgment, R=BoothSlopRules, FP=BoothFilterProfile, UI=BoothFilterProfileUI,A=MiruSigAchievement,seed=MiruSigAchievementSeed;
  if(window.top!==window.self || !P.isListUrl(location.href))return;
  if(document.readyState==="loading")await new Promise(r=>document.addEventListener("DOMContentLoaded",r,{once:true}));
  if(document.getElementById("mirusig-mobile-toolbar"))return;
  const version="__MIRUSIG_MOBILE_VERSION__";
  const key="mirusig-mobile-v1", sel="li.item-card[data-product-id]", lev={mild:[8,"badge"],standard:[8,"hide"],strong:[6,"hide"]};
  const css=".mirusig-mobile-hidden{display:none!important} #mirusig-mobile-toolbar,#mirusig-mobile-hidden{box-sizing:border-box;margin:8px 0;padding:10px;border:1px solid #aaa;border-radius:8px;background:#fff;color:#222;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif;max-width:100%} #mirusig-mobile-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap} #mirusig-mobile-toolbar button,#mirusig-mobile-toolbar select,#mirusig-mobile-hidden button,.mirusig-mobile-actions button{box-sizing:border-box;cursor:pointer;min-height:44px;min-width:44px;padding:5px 8px;border:1px solid #888;border-radius:6px;background:white;color:#222;font:inherit;max-width:100%} #mirusig-mobile-hidden summary{cursor:pointer;min-height:44px;display:flex;align-items:center} .mirusig-mobile-actions{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0;max-width:100%;font:12px system-ui,sans-serif} .mirusig-mobile-actions button{flex:1 1 auto} .mirusig-mobile-actions[hidden]{display:none!important} #mirusig-mobile-hidden ul{padding:0;list-style:none} #mirusig-mobile-hidden li{padding:8px 0;border-top:1px solid #ddd} #mirusig-mobile-hidden small{display:block;color:#555} #mirusig-mobile-toggle{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.3} #mirusig-mobile-version{font-size:12px;font-weight:650;line-height:1.2} #mirusig-mobile-toggle[aria-pressed=true]{background:#126b63;color:white}";
  const thumbnailCSS=" #mirusig-mobile-hidden .mirusig-mobile-hidden-row{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:start;padding:10px 0} #mirusig-mobile-hidden .mirusig-mobile-has-thumb{grid-template-columns:80px minmax(0,1fr)} #mirusig-mobile-hidden .mirusig-mobile-thumb{box-sizing:border-box;width:80px;height:80px;object-fit:contain;border-radius:5px;background:#f1f3f4;display:block} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc{min-width:0;overflow-wrap:anywhere} #mirusig-mobile-hidden .mirusig-mobile-hidden-desc button{margin-top:4px}";
  const profileCSS=" #mirusig-mobile-profile{min-width:0;max-width:100%;font-size:16px} #mirusig-mobile-profile-manager{box-sizing:border-box;max-width:100%;padding:8px 10px;margin:8px 0;background:white;color:#222;border:1px solid #aaa;border-radius:8px;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif} #mirusig-mobile-profile-manager summary{min-height:44px;cursor:pointer;display:flex;align-items:center;justify-content:space-between} #mirusig-mobile-profile-manager summary::after{content:' ▾'} #mirusig-mobile-profile-manager[open] summary::after{content:' ▴'} #mirusig-mobile-profile-manager label{display:block;margin:8px 0} #mirusig-mobile-profile-manager textarea,#mirusig-mobile-profile-manager select,#mirusig-mobile-profile-manager input{box-sizing:border-box;display:block;max-width:100%;width:100%;min-height:48px;font-size:16px;border:1px solid #888;border-radius:6px} #mirusig-mobile-profile-manager textarea{min-height:110px;padding:8px} #mirusig-mobile-profile-manager button{min-height:48px;padding:6px 10px;border:1px solid #888;border-radius:6px;background:#fff;color:#222;font-size:16px} #mirusig-mobile-profile-manager .mirusig-profile-actions{display:flex;flex-wrap:wrap;gap:6px}";
  const achievementCSS=" .mirusig-achievement-badge{display:inline-block;padding:1px 5px;margin:2px 0 2px 4px;font-size:11px;line-height:1.5;white-space:nowrap;border:1px solid #a6c6b5;border-radius:4px;background:#f1f7f3;color:#275845} #mirusig-mobile-achievement{background:white;border:1px solid #aaa;border-radius:8px;padding:8px 10px;margin:8px 0;font:14px/1.5 system-ui,sans-serif;color:#222} #mirusig-mobile-achievement summary{min-height:44px;display:flex;align-items:center;cursor:pointer} #mirusig-mobile-achievement label{display:flex;align-items:center;gap:8px;min-height:44px} #mirusig-mobile-achievement input[type=number]{width:120px;max-width:100%;font-size:16px;min-height:44px;border:1px solid #aaa;border-radius:6px} #mirusig-mobile-achievement button{font-size:16px;min-height:44px;border:1px solid #aaa;border-radius:6px;background:white;padding:6px 12px}";
  function clean(v){
    const s={enabled:true,level:"standard",achievementEnabled:true,achievementThreshold:A.DEFAULT,overrides:Object.create(null),blocked:Object.create(null)};
    if(!v||typeof v!=="object")return s;
    s.enabled=v.enabled!==false;s.achievementEnabled=v.achievementEnabled!==false;s.achievementThreshold=A.threshold(v.achievementThreshold);s.level=Object.hasOwn(lev,v.level)?v.level:"standard";
    for(const [id,o] of Object.entries(v.overrides||{}))if(/^\d+$/.test(id)&&o&&["manual-show","manual-hide"].includes(o.kind))s.overrides[id]={kind:o.kind,shopKey:P.isShopKey(o.shopKey)?o.shopKey:null};
    for(const [k,name] of Object.entries(v.blocked||{}))if(P.isShopKey(k))s.blocked[k]=typeof name==="string"?name.slice(0,200):k;
    return s;
  }
  const achievementKey="mirusig-mobile-achievement-v1";
  function cleanEvidence(v){const docs=Object.create(null);if(v&&typeof v==="object")for(const [k,r] of Object.entries(v))if(P.isShopKey(k)&&A.stronger(null,r))docs[k]=r;return docs;}
  let state,profileState,evidence;
  try {state=clean(await GM.getValue(key,null));profileState=FP.cleanStore(await GM.getValue(FP.KEY,null));evidence=cleanEvidence(await GM.getValue(achievementKey,null));await GM.addStyle(css+thumbnailCSS+profileCSS+achievementCSS);}
  catch(e){console.warn("MiruSig mobile: storage or style unavailable",e);return;}
  const occ=P.createOccupancy(60);
  let list=null,scheduled=false,queue=Promise.resolve(),observer=null,lastHidden=new Map();
  const node=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
  const button=(txt,fn)=>{const e=node("button",txt);e.type="button";e.addEventListener("click",ev=>{ev.preventDefault();ev.stopPropagation();fn();});return e;};
  const toolbar=node("section");toolbar.id="mirusig-mobile-toolbar";toolbar.setAttribute("aria-label","ミルシグ");
  const toggle=button("ミルシグ ON",()=>commit(s=>{s.enabled=!s.enabled;}));toggle.id="mirusig-mobile-toggle";const toggleLabel=node("span","ミルシグ ON"),versionLabel=node("small","v"+version);versionLabel.id="mirusig-mobile-version";toggle.replaceChildren(toggleLabel,versionLabel);
  const level=node("select");level.setAttribute("aria-label","非表示の強さ");
  for(const [v,t] of Object.entries({mild:"控えめ",standard:"標準",strong:"強め"})){const o=node("option",t);o.value=v;level.append(o);}
  const customLevel=node("option","カスタム");customLevel.value="custom";customLevel.disabled=true;level.append(customLevel);
  level.addEventListener("change",()=>{const v=level.value;if(!lev[v])return;if(FP.active(profileState))commitProfile(s=>FP.withStrength(s,...lev[v]));else commit(s=>{s.level=v;});});
  const purpose=node("select");purpose.id="mirusig-mobile-profile";purpose.setAttribute("aria-label","フィルタープロファイル");purpose.addEventListener("change",()=>{const n=purpose.value;commitProfile(s=>FP.select(s,n));});
  const manager=node("details");manager.id="mirusig-mobile-profile-manager";manager.append(node("summary","プロファイル管理"),node("div"));
  const managerUI=UI.mount(manager.lastChild,{read:async()=>profileState,mutate:commitProfile,base:()=>FP.validate({schema:FP.SCHEMA,name:"自分用",r6Threshold:lev[state.level][0],borderlineBehavior:lev[state.level][1]})});
  const achievement=node("details");achievement.id="mirusig-mobile-achievement";achievement.append(node("summary","実績表示の設定"));
  const enabledField=node("input");enabledField.type="checkbox";enabledField.id="mirusig-achievement-enabled";enabledField.checked=state.achievementEnabled;
  const enabledLabel=node("label","実績ありの目印を表示");enabledLabel.prepend(enabledField);
  const countField=node("input");countField.type="number";countField.id="mirusig-achievement-threshold";countField.min="1";countField.max=String(A.MAX);countField.step="1";countField.value=state.achievementThreshold;
  const countLabel=node("label","1商品のスキ！数");countLabel.append(countField);
  const badgeStatus=node("p");badgeStatus.setAttribute("role","status");
  const badgeSave=button("保存",()=>{const n=Number(countField.value);if(A.threshold(n)!==n){badgeStatus.textContent="1以上の整数を入力してください。";return;}commit(s=>{s.achievementEnabled=enabledField.checked;s.achievementThreshold=n;}).then(()=>{badgeStatus.textContent="保存しました。";}).catch(()=>{badgeStatus.textContent="保存できませんでした。";});});
  achievement.append(enabledLabel,countLabel,badgeSave,node("p","既定5,000以上。確認済み商品のスキ！数を参考にした目印です。品質・販売数ではなく、非表示判定には使いません。"),badgeStatus);
  const status=node("span");status.setAttribute("aria-live","polite");
  const details=node("details");details.id="mirusig-mobile-hidden";const summary=node("summary"),body=node("div");details.append(summary,body);
  const jump=button("非表示一覧",()=>{details.open=true;details.scrollIntoView({block:"start"});});
  toolbar.append(toggle,level,status,jump,purpose);
  details.addEventListener("toggle",renderHidden);
  function commit(change){
    const task=queue.then(async()=>{const next=clean(await GM.getValue(key,null));change(next);await GM.setValue(key,next);state=next;render();return state;});
    queue=task.catch(()=>{status.textContent="設定の保存に失敗しました";});return task;
  }
  function commitProfile(change){
    const task=queue.then(async()=>{const next=change(FP.cleanStore(await GM.getValue(FP.KEY,null)));await GM.setValue(FP.KEY,next);profileState=next;render();return profileState;});
    queue=task.catch(()=>{status.textContent="プロファイルの保存に失敗しました";});return task;
  }
  function extract(el){
    const get=s=>(el.querySelector(s)?.textContent||"").trim();
    return {el,id:el.dataset.productId,title:get(".item-card__title-anchor--multiline").replace(/\s+/g," "),shop:get(".item-card__shop-name"),shopKey:P.shopKey(el.querySelector(".item-card__shop-name-anchor")?.getAttribute("href"),el.dataset.productBrand),price:get(".price"),category:get(".item-card__category-anchor")};
  }
  // Use the public thumbnail already carried by the BOOTH card, not a new item-page lookup.
  function thumbnailURL(x){
    const a=x.el.querySelector(".item-card__thumbnail-image");
    const img=x.el.querySelector(".item-card__thumbnail img");
    const raw=a?.getAttribute("data-original")||img?.currentSrc||img?.getAttribute("data-src")||img?.getAttribute("src");
    if(!raw)return null;
    try{
      const u=new URL(raw);
      if(u.protocol!=="https:"||u.hostname!=="booth.pximg.net"||u.port||u.username||u.password||!u.pathname.split("/").some((v,i,p)=>v==="i"&&p[i+1]===x.id))return null;
      return u.href;
    }catch(_){return null;}
  }
  function restore(x){commit(s=>{s.overrides[x.id]={kind:"manual-show",shopKey:x.shopKey};});}
  function hide(x){commit(s=>{s.overrides[x.id]={kind:"manual-hide",shopKey:x.shopKey};});}
  function block(x){if(!x.shopKey)return;commit(s=>{for(const [id,o] of Object.entries(s.overrides))if(o.shopKey===x.shopKey&&o.kind==="manual-show")delete s.overrides[id];s.blocked[x.shopKey]=x.shop||x.shopKey;});}
  const actionMap=new WeakMap();
  function actions(x){
    let a=actionMap.get(x.el);
    if(!a||!a.isConnected){a=node("div");a.className="mirusig-mobile-actions";const h=button("隠す",()=>hide(extract(x.el)));h.dataset.hide="";const b=button("店ごと隠す",()=>block(extract(x.el)));b.dataset.shopBlock="";a.append(h,b);x.el.append(a);actionMap.set(x.el,a);}
    a.hidden=!state.enabled;a.querySelector("[data-shop-block]").disabled=!x.shopKey;
  }
  let evidenceSaveQueued=false,evidenceDirty=false;
  function storeEvidence(){
    evidenceDirty=true;if(evidenceSaveQueued)return;
    evidenceSaveQueued=true;evidenceDirty=false;
    const task=queue.then(async()=>{const merged=cleanEvidence(await GM.getValue(achievementKey,null));for(const [k,r] of Object.entries(evidence))merged[k]=A.stronger(merged[k],r);await GM.setValue(achievementKey,merged);for(const [k,r] of Object.entries(merged))evidence[k]=A.stronger(evidence[k],r);});
    queue=task.catch(()=>{}).finally(()=>{evidenceSaveQueued=false;if(evidenceDirty)storeEvidence();});
  }
  function collectBadgeEvidence(all){
    if(!state.enabled||!state.achievementEnabled)return;
    let changed=false;
    for(const x of all){
      const b=x.el.querySelector(".l-item-card-favorite button");
      if(!x.shopKey||!b||!b.getClientRects().length||getComputedStyle(b).visibility==="hidden")continue;
      const count=A.parseCount(b.textContent),old=A.stronger(evidence[x.shopKey],seed[x.shopKey]);
      if(count!==null&&count>0&&(!old||count>old.count)){
        evidence[x.shopKey]={id:x.id,count,observedAt:new Date().toISOString()};changed=true;
      }
    }
    if(changed)storeEvidence();
  }
  function paintBadge(x){
    let b=x.el.querySelector(".mirusig-achievement-badge");
    const r=A.stronger(evidence[x.shopKey],seed[x.shopKey]);
    if(!state.enabled||!state.achievementEnabled||!A.qualifies(r,state.achievementThreshold)){b?.remove();return;}
    if(!b){const anchor=x.el.querySelector(".item-card__shop-name");if(!anchor)return;b=node("span","実績あり");b.className="mirusig-achievement-badge";anchor.insertAdjacentElement("afterend",b);}
    b.title="確認済み商品：スキ！ "+r.count.toLocaleString("ja-JP")+" 件（"+r.observedAt.slice(0,10)+" 観測）";b.setAttribute("aria-label",b.title);
  }
  function render(){
    if(!list?.isConnected||!P.isListUrl(location.href))return;
    const all=Array.from(list.querySelectorAll(sel),extract).filter(x=>/^\d+$/.test(x.id));
    const uniq=Array.from(new Map(all.map(x=>[x.id,x])).values());
    collectBadgeEvidence(all);
    const profile=FP.active(profileState);
    const [threshold,border]=profile?[profile.r6Threshold,profile.borderlineBehavior]:lev[state.level];const rules=new Map(R.judgeAll(uniq,{rules:profile?profile.rules:{r7:false}}).map(x=>[x.id,x]));
    occ.observe(P.generationKey(location.href)+"|"+(profile?profile.name:""),uniq,threshold);
    const hidden=new Map();let total=0;
    for(const x of all){
      actions(x);paintBadge(x);
      const purposeResult=FP.evaluate(profile,x);
      const r=J.resolveDisplay({enabled:state.enabled,mode:"heuristic",modelConfigured:false,override:state.overrides[x.id]?.kind||"none",shopBlocked:!!state.blocked[x.shopKey],profileHidden:purposeResult.hidden,profileReasons:purposeResult.reasons,burst:(!profile||profile.rules.r6)&&occ.isSuppressed(x.shopKey),rule:rules.get(x.id),borderlineBehavior:border});
      const h=r.verdict==="hidden";x.el.classList.toggle("mirusig-mobile-hidden",h);if(h){hidden.set(x.id,{x,r});total++;}
    }
    toggleLabel.textContent="ミルシグ "+(state.enabled?"ON":"OFF");toggle.setAttribute("aria-pressed",String(state.enabled));level.value=profile?(Object.keys(lev).find(k=>lev[k][0]===threshold&&lev[k][1]===border)||"custom"):state.level;UI.fillSelect(purpose,profileState);managerUI.refresh(profileState);status.textContent=total+" / "+all.length+"件非表示";summary.textContent="非表示の商品 "+hidden.size+"件";
    jump.disabled=!state.enabled;details.hidden=!state.enabled;
    lastHidden=hidden;renderHidden();
  }
  function renderHidden(){
    body.replaceChildren();
    if(!details.open||!state.enabled)return;
    const back=button("一覧へ戻る",()=>toolbar.scrollIntoView({block:"start"}));
    body.append(back);
    const ul=node("ul");
    for(const {x,r} of lastHidden.values()){
      const li=node("li");li.className="mirusig-mobile-hidden-row";
      const src=thumbnailURL(x);
      if(src){
        const img=node("img");img.className="mirusig-mobile-thumb";img.alt="";img.width=80;img.height=80;img.loading="lazy";img.setAttribute("fetchpriority","low");img.decoding="async";
        li.classList.add("mirusig-mobile-has-thumb");
        img.addEventListener("error",()=>{img.remove();li.classList.remove("mirusig-mobile-has-thumb");},{once:true});
        img.src=src;li.append(img);
      }
      const desc=node("div");desc.className="mirusig-mobile-hidden-desc";
      desc.append(node("div",x.title||"商品 "+x.id),node("small",x.shop+"："+r.reasons.join(" / ")));
      const b=button("戻す",()=>restore(x));b.dataset.restore=x.id;b.setAttribute("aria-label",(x.title||"商品 "+x.id)+"を戻す");desc.append(b);
      li.append(desc);ul.append(li);
    }
    body.append(ul);
    if(Object.keys(state.blocked).length){body.append(node("h3","非表示のショップ"));for(const [k,name] of Object.entries(state.blocked)){const row=node("div",name+" ");const b=button("解除",()=>commit(s=>{delete s.blocked[k];}));b.dataset.shopUnblock=k;row.append(b);body.append(row);}}
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;attach();render();});}
  function attach(){
    if(list?.isConnected)return;
    observer?.disconnect();const first=document.querySelector(sel);list=first?.closest("div.market-items")||first?.closest("ul")||null;
    if(!list?.parentElement)return;
    list.before(toolbar,manager,achievement);list.after(details);
    observer=new MutationObserver(ms=>{if(ms.some(m=>{const t=m.target.nodeType===1?m.target:m.target.parentElement;if(t?.closest(".mirusig-mobile-actions"))return false;if(m.type==="attributes"||m.type==="characterData")return !!t?.closest(sel);return [...m.addedNodes,...m.removedNodes].some(n=>n.nodeType===1&&(n.matches(sel)||n.querySelector(sel)))||!!t?.closest(".item-card__title-anchor--multiline,.item-card__shop-name,.price,.item-card__category-anchor,.l-item-card-favorite");}))schedule();});
    observer.observe(list,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-product-id","data-product-brand","href"]});
  }
  const rootObserver=new MutationObserver(()=>{if(!list?.isConnected)schedule();});
  rootObserver.observe(document.body,{childList:true,subtree:true});
  window.addEventListener("focus",()=>{queue=queue.then(async()=>{state=clean(await GM.getValue(key,null));profileState=FP.cleanStore(await GM.getValue(FP.KEY,null));evidence=cleanEvidence(await GM.getValue(achievementKey,null));enabledField.checked=state.achievementEnabled;countField.value=state.achievementThreshold;render();}).catch(()=>{});});
  attach();render();
})().catch(e=>console.warn("MiruSig mobile:",e));
