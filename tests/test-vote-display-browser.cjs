const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const root=process.cwd(),ext=path.join(root,"extension"),out=fs.mkdtempSync(path.join(root,".test-output-vote-mv3-"));
const card=i=>'<li class="item-card" data-product-id="'+i+'" data-product-brand="demo'+i+'"><div class="thumb">サンプル '+i+'</div><div class="item-card__title"><span class="item-card__title-anchor--multiline">架空の作品 '+i+'</span></div><a class="item-card__shop-name-anchor" href="https://demo'+i+'.booth.pm/"><span class="item-card__shop-name">Sample shop '+i+'</span></a><div class="price-row"><span class="price">¥ 500</span><div class="l-item-card-favorite"><button>♡ スキ！</button></div></div></li>';
const html='<!doctype html><html lang="ja"><meta charset="utf-8"><style>body{font:16px system-ui;background:#eef2f5;color:#253047;padding:24px}h1{font-size:23px}.market-items{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;list-style:none;padding:0}.item-card{border:1px solid #d4dce2;background:white;border-radius:8px;padding:12px}.thumb{display:grid;place-content:center;aspect-ratio:4/3;background:#dce8e7;border-radius:5px;color:#526e75}.price-row{display:flex;justify-content:space-between;align-items:center}.item-card__title{margin-top:10px}.price{white-space:nowrap}</style><body><h1>BOOTH商品一覧（合成テスト）</h1><ul class="market-items">'+[101,102,103].map(card).join('')+'</ul></body></html>';
(async()=>{
const c=await chromium.launchPersistentContext(path.join(out,"profile"),{executablePath:process.env.CHROME_PATH||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true,viewport:{width:920,height:740},args:["--disable-extensions-except="+ext,"--load-extension="+ext,"--disable-background-networking"]});
try{
 const sw=c.serviceWorkers()[0]||await c.waitForEvent("serviceworker",{timeout:15000}), id=new URL(sw.url()).hostname;
 await sw.evaluate(()=>chrome.storage.sync.set({mode:"heuristic",enabled:true,hideStyle:"bottom"}));
 let external=0;
 await c.route("https://**/*",async r=>{const u=new URL(r.request().url());if(u.origin==="https://booth.pm"&&r.request().resourceType()==="document")return r.fulfill({contentType:"text/html",body:html});external++;return r.abort();});
 const p=await c.newPage(),q=await c.newPage();await p.goto("https://booth.pm/ja/browse/VRChat?sort=new");await q.goto("https://booth.pm/ja/browse/VRChat?sort=new&page=2");
 const waitCount=(page,n)=>page.waitForFunction(n=>document.querySelectorAll(".mirusig-list-vote").length===n,n);
 for(const t of [p,q]){await t.locator(".mirusig-list-hide-btn").first().waitFor();await waitCount(t,0);assert.equal(await t.locator('[data-act=openVoteData]').count(),0);}
 await p.screenshot({path:path.join(out,"01-default-off.png")});
 const popup=await c.newPage(); await popup.goto("chrome-extension://"+id+"/popup.html");
 const opt=await c.newPage();await opt.goto("chrome-extension://"+id+"/options.html");await opt.locator("#navVotes").click();
 const cb=popup.locator("#showPreferenceVotes"), ob=opt.locator("#showPreferenceVotes");assert.equal(await cb.isChecked(),false);
 await cb.check();for(const t of [p,q])await waitCount(t,6);
 await opt.waitForFunction(()=>document.querySelector("#showPreferenceVotes").checked===true);
 await p.screenshot({path:path.join(out,"02-opt-in.png")});await popup.screenshot({path:path.join(out,"03-popup.png")});
 await p.locator('li[data-product-id="101"] [data-choice="show"]').click();
 await p.waitForFunction(()=>document.querySelector('li[data-product-id="101"] [data-choice="show"]').getAttribute("aria-pressed")==="true");
 await q.waitForFunction(()=>document.querySelector('li[data-product-id="101"] [data-choice="show"]').getAttribute("aria-pressed")==="true");
 const before=await sw.evaluate(()=>chrome.storage.local.get("preferenceVotes"));
 await ob.uncheck();for(const t of [p,q])await waitCount(t,0);
 assert.deepEqual(await sw.evaluate(()=>chrome.storage.local.get("preferenceVotes")),before);
 await popup.waitForFunction(()=>document.querySelector("#showPreferenceVotes").checked===false);
 await p.reload();await p.locator(".mirusig-list-hide-btn").first().waitFor();await waitCount(p,0);
 await cb.check();await waitCount(p,6);await waitCount(q,6);
 assert.equal(await p.locator('li[data-product-id="101"] [data-choice="show"]').getAttribute("aria-pressed"),"true");
 await sw.evaluate(()=>chrome.storage.sync.set({enabled:false}));await waitCount(p,0);await waitCount(q,0);
 await sw.evaluate(()=>chrome.storage.sync.set({enabled:true}));await waitCount(p,6);await waitCount(q,6);
 assert.deepEqual(await sw.evaluate(()=>chrome.storage.local.get("preferenceVotes")),before);assert.equal(external,0);
 console.log("PASS real MV3: default OFF, popup/option sync across two tabs, vote retained, reload, master OFF/ON, no network. Evidence: "+out);
}finally{await c.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
