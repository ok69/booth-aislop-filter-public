const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const root=process.cwd(),ext=path.join(root,"extension");
const cdn=id=>"https://booth.pximg.net/i/"+id+"/fixture.png";
const card=(id,src)=>'<li class="item-card" data-product-id="'+id+'" data-product-brand="shop'+id+'"><div class="item-card__thumbnail"><div class="item-card__thumbnail-image" data-original="'+src+'"></div></div><span class="item-card__title-anchor--multiline">Synthetic '+id+'</span><a class="item-card__shop-name-anchor" href="https://shop'+id+'.booth.pm/"><span class="item-card__shop-name">Shop '+id+'</span></a></li>';
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"mirusig-archive-thumbs-"));
 const c=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_PATH||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",headless:true,viewport:{width:720,height:700},args:["--disable-extensions-except="+ext,"--load-extension="+ext,"--disable-background-networking"]});
 try{
 const sw=c.serviceWorkers()[0]||await c.waitForEvent("serviceworker",{timeout:15000});
 await sw.evaluate(()=>chrome.storage.sync.set({mode:"heuristic",enabled:true,hideStyle:"bottom"}));
 const got=[],unexpected=[];
 await c.route("https://**/*",async r=>{
  const u=new URL(r.request().url());
  if(u.origin==="https://booth.pm"&&r.request().resourceType()==="document")return r.fulfill({contentType:"text/html",body:'<!doctype html><html lang="ja"><meta charset="utf-8"><body><ul class="market-items">'+card("101",cdn("101"))+card("102",cdn("999"))+card("103","https://evil.test/i/103/x.png")+card("104",cdn("104"))+'</ul></body></html>'});
  if(u.hostname==="booth.pximg.net"&&r.request().resourceType()==="image"){got.push(u.href);if(u.pathname.includes("/104/"))return r.abort();return r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>'});}
  unexpected.push(u.href);return r.abort();
 });
 const p=await c.newPage();await p.goto("https://booth.pm/ja/browse/VRChat?sort=new");
 for(const id of ["101","102","103","104"])await p.locator('li[data-product-id="'+id+'"]').getByRole("button",{name:"隠す",exact:true}).click();
 const archive=p.locator("#mirusig-list-hidden-section");
 await archive.waitFor();assert.equal(await archive.locator("img").count(),0);assert.deepEqual(got,[]);
 await archive.locator("summary").click();
 await p.waitForFunction(()=>document.querySelector("#mirusig-list-hidden-section img")?.complete===true&&document.querySelector("#mirusig-list-hidden-section img")?.naturalWidth>0,null,{timeout:4000});
 await p.waitForFunction(()=>document.querySelectorAll("#mirusig-list-hidden-section img").length===1);
 assert.equal(await archive.locator("img").getAttribute("src"),cdn("101"));
 assert.deepEqual(got.sort(),[cdn("101"),cdn("104")].sort());assert.deepEqual(unexpected,[]);
 assert.equal(await archive.getByRole("button",{name:"戻す",exact:true}).count(),4);
 await archive.getByRole("button",{name:"戻す",exact:true}).first().click();
 await p.waitForFunction(()=>getComputedStyle(document.querySelector("li[data-product-id='101']")).display!=="none"&&document.querySelector("#mirusig-list-hidden-section summary").textContent.includes("3件"));
  console.log("PASS archive images on open only; correct product/CDN guard, failed image text fallback, restore");
 await p.locator('li[data-product-id="102"] .item-card__thumbnail-image').evaluate(e=>e.setAttribute("data-original","https://booth.pximg.net/i/102/fixture.png"));
 await p.waitForFunction(()=>document.querySelector("#mirusig-list-hidden-section img")?.src.includes("/102/"));
 await p.waitForFunction(()=>document.querySelectorAll("#mirusig-list-hidden-section img").length===1);assert.equal(await archive.locator("img").count(),1);
 console.log("PASS late thumbnail hydration in hidden item");
 await archive.locator("summary").click();await p.waitForFunction(()=>!document.querySelector("#mirusig-list-hidden-section img"));
 await sw.evaluate(()=>chrome.storage.sync.set({hideStyle:"remove"}));
 const panel=p.locator("#mirusig-list-panel");await panel.locator("[data-act=list]").click();
 await panel.locator(".mirusig-list-row img").first().waitFor();
 assert.equal(await panel.locator(".mirusig-list-row img").first().getAttribute("src"),cdn("102"));
 await panel.locator("[data-act=list]").click();assert.equal(await panel.locator("img.mirusig-mini-thumb").count(),0);
 assert.deepEqual(unexpected,[]);
 console.log("PASS panel hidden-list thumbnails, close removes secondary images");
 }finally{await c.close()}
})().catch(e=>{console.error(e);process.exitCode=1});