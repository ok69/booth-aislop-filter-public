const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os"),assert=require("node:assert/strict");
const root=process.cwd(),ext=path.join(root,"extension");
const card=(id,shop,count)=>'<li class="item-card" data-product-id="'+id+'" data-product-brand="'+shop+'"><div class="item-card__title"><a class="item-card__title-anchor--multiline">Fixture '+id+'</a></div><div class="item-card__shop-name"><a class="item-card__shop-name-anchor" href="https://'+shop+'.booth.pm/">'+shop+'</a></div><div class="price">¥500</div><div class="item-card__category-anchor">3D衣装</div><div class="l-item-card-favorite"><button>'+count+'</button></div></li>';
const html=cards=>'<!doctype html><html lang="ja"><meta charset="utf-8"><body><div class=market-items><ul>'+cards.join("")+'</ul></div></body></html>';
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"mirusig-shop-achievement-"));
 const c=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_PATH||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true,viewport:{width:1000,height:800},args:["--disable-extensions-except="+ext,"--load-extension="+ext,"--disable-background-networking"]});
 try{
  let sw=c.serviceWorkers()[0];if(!sw)sw=await c.waitForEvent("serviceworker",{timeout:15000});
  const id=new URL(sw.url()).hostname;
  await sw.evaluate(()=>chrome.storage.sync.set({mode:"heuristic",enabled:true,shopAchievementEnabled:true}));
  let external=0;
  await c.route("https://**/*",async r=>{
   const url=new URL(r.request().url());
   if(url.origin!=="https://booth.pm"||r.request().resourceType()!=="document"){external++;return r.abort();}
   const rows=url.searchParams.get("page")==="2"?[card(22,"fixture-high","スキ！"),card(23,"fixture-unknown","スキ！")]:[card(1,"fixture-low","4,999"),card(2,"fixture-high","5,000"),card(3,"fixture-high","スキ！"),card(4,"fixture-unknown","スキ！"),card(5,"fixture-sum","3,000"),card(6,"fixture-sum","3,000")];
   return r.fulfill({status:200,contentType:"text/html",body:html(rows)});
  });
  let p=await c.newPage();await p.goto("https://booth.pm/ja/browse/VRChat?sort=new");
  const marked=()=>p.locator(".mirusig-achievement-badge").evaluateAll(es=>es.map(x=>x.closest("li").dataset.productId).sort());
  const settle=async expect=>{await p.waitForFunction(ids=>JSON.stringify([...document.querySelectorAll(".mirusig-achievement-badge")].map(x=>x.closest("li").dataset.productId).sort())===JSON.stringify(ids),expect);assert.deepEqual(await marked(),expect);};
  await settle(["2","3"]); console.log("PASS 5000 boundary, same shop, no sum/unknown");
  await p.locator('li[data-product-id="4"] .l-item-card-favorite button').evaluate(b=>b.textContent="5,001");await settle(["2","3","4"]);console.log("PASS async numeric hydration");
  await sw.evaluate(()=>chrome.storage.sync.set({shopAchievementThreshold:6000}));await settle([]);console.log("PASS user threshold live updates");
  await sw.evaluate(()=>chrome.storage.sync.set({shopAchievementThreshold:5000}));await settle(["2","3","4"]);
  await p.goto("https://booth.pm/ja/browse/VRChat?sort=new&page=2");await settle(["22","23"]);console.log("PASS persisted shop evidence across navigation");
  await sw.evaluate(()=>chrome.storage.sync.set({shopAchievementEnabled:false}));await settle([]);console.log("PASS independent badge toggle");
  await sw.evaluate(()=>chrome.storage.sync.set({shopAchievementEnabled:true}));await settle(["22","23"]);
  await sw.evaluate(()=>chrome.storage.sync.set({enabled:false}));await settle([]);console.log("PASS OFF restores natural page");
  console.log("external attempted requests",external);
  const options=await c.newPage();await options.goto("chrome-extension://"+id+"/options.html");
  await options.locator("#shopAchievementThreshold").waitFor();assert.equal(await options.locator("#shopAchievementThreshold").inputValue(),"5000");
  await options.locator("#shopAchievementThreshold").fill("7000");await options.locator("#save").click(); await options.waitForFunction(()=>chrome.storage.sync.get("shopAchievementThreshold").then(x=>x.shopAchievementThreshold===7000));console.log("PASS real options save");
 }finally{await c.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
