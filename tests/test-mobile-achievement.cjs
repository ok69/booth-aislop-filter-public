const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const path=require("node:path"),assert=require("node:assert/strict");
const card=(id,shop,count)=>'<li class="item-card" data-product-id="'+id+'" data-product-brand="'+shop+'"><a class="item-card__title-anchor--multiline">Fixture '+id+'</a><a class="item-card__shop-name-anchor" href="https://'+shop+'.booth.pm/"><span class="item-card__shop-name">'+shop+'</span></a><div class="price">¥500</div><div class="item-card__category-anchor">3D衣装</div><div class="l-item-card-favorite"><button>'+count+'</button></div></li>';
(async()=>{
 const b=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true});
 try{
  const c=await b.newContext({viewport:{width:320,height:640},hasTouch:true,isMobile:true});
  const state={"mirusig-mobile-v1":{enabled:true,level:"mild",overrides:{},blocked:{}}};
  await c.exposeBinding("readState",(_,k,d)=>structuredClone(state[k]??d));await c.exposeBinding("writeState",(_,k,v)=>{state[k]=structuredClone(v);});
  await c.addInitScript(()=>{window.GM={getValue:async(k,d)=>readState(k,d),setValue:async(k,v)=>writeState(k,v),addStyle:async(css)=>{const s=document.createElement("style");s.textContent=css;document.head.append(s)}}});
  let external=0;
  await c.route("https://**/*",r=>{
   const url=new URL(r.request().url());if(url.origin!=="https://booth.pm"||r.request().resourceType()!=="document"){external++;return r.abort();}
   const cards=url.searchParams.get("page")==="2"?[card(22,"fixture-high","スキ！"),card(23,"fixture-unknown","スキ！")]:[card(1,"fixture-low","4,999"),card(2,"fixture-high","5,000"),card(3,"fixture-high","スキ！"),card(4,"fixture-unknown","スキ！"),card(5,"fixture-sum","3,000"),card(6,"fixture-sum","3,000")];
   return r.fulfill({contentType:"text/html",body:'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0}.market-items ul{padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.item-card{min-width:0;list-style:none}</style><div class="market-items"><ul>'+cards.join("")+'</ul></div>'});
  });
  const p=await c.newPage(),inject=()=>p.addScriptTag({path:path.join(process.cwd(),"mobile/mirusig-mobile.user.js")});
  await p.goto("https://booth.pm/ja/browse/VRChat?sort=new");await inject();await p.locator("#mirusig-mobile-toolbar").waitFor();
  const settle=ids=>p.waitForFunction(ids=>JSON.stringify([...document.querySelectorAll(".mirusig-achievement-badge")].map(x=>x.closest("li").dataset.productId).sort())===JSON.stringify(ids),ids);
  await settle(["2","3"]);console.log("PASS default 5000 inclusive, same shop, no sum");
  await p.locator('li[data-product-id="4"] .l-item-card-favorite button').evaluate(b=>b.textContent="5,001");await settle(["2","3","4"]);console.log("PASS hydrated numeric count");
  await p.locator("#mirusig-mobile-achievement summary").click();
  await p.locator("#mirusig-achievement-threshold").fill("6000");await p.locator("#mirusig-mobile-achievement button").click();await settle([]);assert.equal(state["mirusig-mobile-v1"].achievementThreshold,6000);assert.equal(state["mirusig-mobile-v1"].level,"mild");console.log("PASS threshold saves without resetting strength");
  await p.locator("#mirusig-achievement-threshold").fill("5000");await p.locator("#mirusig-mobile-achievement button").click();await settle(["2","3","4"]);
  await p.goto("https://booth.pm/ja/browse/VRChat?sort=new&page=2");await inject();await settle(["22","23"]);console.log("PASS evidence across navigation");
  await p.locator("#mirusig-mobile-achievement summary").click();await p.locator("#mirusig-achievement-enabled").uncheck();await p.locator("#mirusig-mobile-achievement button").click();await settle([]);console.log("PASS hide badge");
  await p.locator("#mirusig-achievement-enabled").check();await p.locator("#mirusig-mobile-achievement button").click();await settle(["22","23"]);await p.locator("#mirusig-mobile-toggle").click();await settle([]);console.log("PASS OFF natural page");
  assert.equal(external,0);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));console.log("PASS no added requests, 320px layout");
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
