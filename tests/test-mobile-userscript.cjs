const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');const script=path.join(root,'mobile','mirusig-mobile.user.js');
(async()=>{
assert.ok(fs.existsSync(script),'generated userscript is missing');
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE || undefined,headless:true});
try{
 const context=await browser.newContext({viewport:{width:320,height:640},isMobile:true,hasTouch:true});
 let storage={},requests=0;
 await context.exposeBinding('getState',()=>structuredClone(storage));
 await context.exposeBinding('setState',(_,key,value)=>{storage[key]=structuredClone(value);});
 await context.addInitScript(()=>{window.GM={getValue:async(key,d)=>{const s=await getState();return s[key]??d;},setValue:async(k,v)=>setState(k,v),addStyle:async(css)=>{const s=document.createElement('style');s.textContent=css;document.head.append(s);}}});
 const card=(i,shop,title)=>`<li class="item-card" data-product-id="${i}" data-product-brand="${shop}"><a class="item-card__title-anchor--multiline">${title}</a><a class="item-card__shop-name-anchor" href="https://${shop}.booth.pm/"><span class="item-card__shop-name">${shop}</span></a><span class="price">¥500</span><a class="item-card__category-anchor">3D</a><button class="native">スキ！</button></li>`;
 const titles=['帽子','赤い靴','小さい星','傘','時計','メガネ','鏡','壁掛け'];
 const html='<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px sans-serif}.market-items{width:100%;box-sizing:border-box}.market-items ul{padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.item-card{min-width:0;list-style:none;border:1px solid #ccc;padding:4px}.item-card>a{display:block}</style><div class="market-items"><ul>'+titles.map((t,i)=>card(i+1,'batch',t)).join('')+card(9,'other','カメラ')+card(10,'other','レンズ')+'</ul></div>';
 await context.route('https://booth.pm/**',r=>{requests++;return r.fulfill({contentType:'text/html',body:html});});
 const page=await context.newPage();
 await page.goto('https://booth.pm/ja/search/VRChat?sort=new');await page.addScriptTag({path:script});await page.locator('#mirusig-mobile-toolbar').waitFor();
 const count=async n=>page.waitForFunction(n=>document.querySelectorAll('li.item-card.mirusig-mobile-hidden').length===n,n);
 const chk=(name)=>console.log('PASS',name);
 await count(8);chk('standard hides eight same-shop products');
 assert.equal(await page.locator('li.item-card').count(),10);chk('all original cards retained');
 assert.equal(await page.locator('#mirusig-mobile-hidden').count(),1);assert.equal(await page.locator('#mirusig-mobile-hidden').evaluate(e=>!!e.closest('.market-items')),false);chk('hidden list outside grid');
 await page.locator('#mirusig-mobile-toggle').click();await count(0);chk('OFF restores all');
 await page.locator('#mirusig-mobile-toggle').click();await count(8);chk('ON restores filter');
 await page.locator('#mirusig-mobile-hidden summary').click();
 await page.locator('#mirusig-mobile-hidden button[data-restore="1"]').click();await count(7);chk('restore in original location');
 await page.locator('li[data-product-id="1"] button[data-shop-block]').click();await count(8);chk('new shop block overrides prior restore');
 await page.locator('#mirusig-mobile-hidden button[data-shop-unblock="batch.booth.pm"]').click();await count(8);chk('unblock does not resurrect earlier restored item');
 await page.locator('li[data-product-id="9"] button[data-hide]').click();await count(9);chk('individual hide');
 await page.reload();await page.addScriptTag({path:script});await count(9);chk('preferences survive page reload');
 await page.evaluate(()=>{const ul=document.querySelector('.market-items ul');const e=document.createElement('li');e.className='item-card';e.dataset.productId='11';e.dataset.productBrand='batch';e.innerHTML='<a class="item-card__title-anchor--multiline">別の商品</a><a class="item-card__shop-name-anchor" href="https://batch.booth.pm/"><span class="item-card__shop-name">batch</span></a><span class="price">¥500</span>';ul.append(e)});await count(10);chk('infinite list newly added matching shop is hidden');
 assert.equal(await page.locator('#mirusig-mobile-toolbar').count(),1);chk('no duplicate toolbar');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));chk('320px no horizontal overflow');
 assert.equal(await page.locator('button.native').count(),10);chk('native favorites intact');
 await page.goto('https://booth.pm/ja/items/123');await page.addScriptTag({path:script});assert.equal(await page.locator('#mirusig-mobile-toolbar').count(),0);chk('product page untouched');
 assert.equal(requests,3);chk('no additional BOOTH requests from script');
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
