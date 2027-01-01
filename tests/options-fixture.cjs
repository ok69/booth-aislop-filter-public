'use strict';
// Exercise the actual settings document and listener code using storage mocks.
// The generated fixture is written only inside the test output folder.
module.exports = function optionsFixture(html) {
  const setup = `
<script>
window.chrome=window.chrome||{};const grants=[];let permissionAllowed=true;chrome.permissions={request:(p,cb)=>{grants.push(p);cb(permissionAllowed);},contains:(p,cb)=>cb(permissionAllowed)};
const fixtureSync={mode:'llm',backend:'laya',layaModel:'booth-personal-0123456789ab'};
const fixtureLocal={manualLabels:{'1':{verdict:'show',source:'manual-restore'}},blockedShops:{A:1},blockedShopKeys:{"b.booth.pm":{name:"B",ts:2}}};
let syncWrites=0;
chrome.storage={onChanged:{addListener(){}},sync:{get:(d,cb)=>cb({...d,...fixtureSync}),set:(v,cb)=>{syncWrites++;Object.assign(fixtureSync,v);cb?.()}},local:{get:(d,cb)=>cb({...d,...fixtureLocal}),set:(v,cb)=>{Object.assign(fixtureLocal,v);cb?.()}}};
const fixtureCredentials={jevApiKey:'',llmApiKey:'',preferenceToken:''};chrome.runtime={sendMessage(m,cb){if(m.type==='credentialEditor'){cb({ok:true,credentials:{...fixtureCredentials}});return;}if(m.type==='credentialSave'){Object.assign(fixtureCredentials,m.credentials);if(m.config){syncWrites++;Object.assign(fixtureSync,m.config);}cb({ok:true});return;}throw Error('external or manual request unexpected')}};
</script>`;
  const checks = `
<pre id="test-result">pending</pre><script>
const tests=[];
const check=(n,p,a)=>tests.push({n,pass:!!p,actual:a});
const el=id=>document.getElementById(id);
const selected=name=>document.querySelector('input[name="'+name+'"]:checked')?.value;
const select=(name,value)=>{document.querySelector('input[name="'+name+'"][value="'+value+'"]').checked=true};
check('legacy display name is explicitly inactive and stable hostname shown',el('blockedShops').textContent.includes('旧表示名・未適用')&&el('blockedShops').textContent.includes('b.booth.pm'),el('blockedShops').textContent);
check('legacy personal generation falls back to rules',selected('mode')==='heuristic',selected('mode'));
check('initial view is ordinary filter settings',!!el('viewBasic')&&!el('viewBasic').hidden&&el('viewVotes')?.hidden&&el('viewAdvanced')?.hidden,!!el('viewBasic'));
check('manual is accessible from settings',document.querySelector('a[href="manual.html"]')?.textContent.includes('使い方'),true);
const helpProfiles=el('help-profiles'),helpRules=el('help-rules'),beforeHelpWrites=syncWrites;
check('help is closed by default',!!helpProfiles&&!helpProfiles.open&&!!helpRules&&!helpRules.open,true);
helpProfiles.querySelector('summary').click();helpRules.querySelector('summary').click();
check('native help can open independently without saves',helpProfiles.open&&helpRules.open&&syncWrites===beforeHelpWrites,true);
helpProfiles.querySelector('summary').click();helpRules.querySelector('summary').click();
check('help can be closed without changing settings',!helpProfiles.open&&!helpRules.open&&syncWrites===beforeHelpWrites,true);

el('navVotes')?.click();check('votes view offers JSON without any training or token setting',!!el('viewVotes')&&!el('viewVotes').hidden&&el('viewAdvanced')?.hidden&&el('generalSave')?.hidden&&el('viewVotes').contains(el('exportPreferences'))&&!el('preferenceToken'),!!el('viewVotes'));
el('navAdvanced')?.click();check('advanced view separates backend settings from vote data',!!el('viewAdvanced')&&!el('viewAdvanced').hidden&&el('viewVotes')?.hidden&&!el('generalSave')?.hidden,!!el('viewAdvanced'));
check('System One separates Jev recommended and experimental Laya from chat',el('systemOneBackendGroup')?.querySelector('[value=jev]')&&el('systemOneBackendGroup')?.querySelector('[value=laya]')&&!el('systemOneBackendGroup')?.querySelector('[value=chat]')&&el('chatBackendGroup')?.querySelector('[value=chat]')&&el('systemOneBackendGroup').textContent.includes('推奨'),el('systemOneBackendGroup')?.textContent);
check('available backends remain limited to implemented adapters',Array.from(document.querySelectorAll('input[name=backend]')).map(x=>x.value).join(',')==='jev,laya,chat',Array.from(document.querySelectorAll('input[name=backend]')).map(x=>x.value));
check('System One vs chat prompt and scope are described clearly',el('systemOneScope')?.textContent.includes('選択式')&&el('chatScope')?.textContent.includes('JSON')&&el('modelScope')?.textContent.includes('商品説明全文'),el('modelScope')?.textContent);
select('mode','hybrid');select('backend','jev');document.querySelector('input[name=backend][value=jev]').dispatchEvent(new Event('change'));check('only selected backend fields visible',!!el('backendJev')&&!el('backendJev').hidden&&el('backendLaya')?.hidden&&el('backendChat')?.hidden,!!el('backendJev'));

check('review defaults, R6 enabled and R7 disabled',el('modelHidePolicy').value==='review'&&el('rule-r6').checked&&!el('rule-r7').checked,[el('modelHidePolicy').value,el('rule-r6').checked,el('rule-r7').checked]);
select('mode','llm');select('backend','jev');el('save').click();
check('legacy ordinary mode remains legacy',fixtureSync.mode==='llm'&&fixtureSync.backend==='jev',fixtureSync.mode);
select('mode','model');el('modelHidePolicy').value='threshold';el('save').click();
check('full model mode and explicit threshold setting are persisted',fixtureSync.mode==='model'&&fixtureSync.modelHidePolicy==='threshold',[fixtureSync.mode,fixtureSync.modelHidePolicy]);
check('saving options does not erase existing manual label or shop list',fixtureLocal.manualLabels['1'].verdict==='show'&&fixtureLocal.blockedShops.A===1,true);
el('jevApiKey').value='synthetic-only';el('jevBaseUrl').value='https://fixture.invalid/v1';el('jevModel').value='fixture';
let before=syncWrites;permissionAllowed=false;el('save').click();
check('denied host leaves active settings unchanged',syncWrites===before&&grants.at(-1).origins[0]==='https://fixture.invalid/*',syncWrites);
permissionAllowed=true;el('save').click();
check('granted host persists chosen endpoint',syncWrites===before+1&&fixtureSync.jevBaseUrl==='https://fixture.invalid/v1',fixtureSync.jevBaseUrl);
select('mode','heuristic');const n=grants.length;permissionAllowed=false;el('save').click();
check('rule mode saves without remote permission request',grants.length===n&&fixtureSync.mode==='heuristic',grants.length);
check('credentials sent only to the vault worker, not local/sync storage',fixtureCredentials.jevApiKey==='synthetic-only'&&!('jevApiKey' in fixtureLocal)&&!('jevApiKey' in fixtureSync),true);
el('jevApiKey').dispatchEvent(new Event('input'));
el('jevBaseUrl').value='https://fixture.invalid/v2';el('jevBaseUrl').dispatchEvent(new Event('input'));
check('same origin path retains key',el('jevApiKey').value==='synthetic-only',true);
el('jevBaseUrl').value='https://fixture.invalid:8443/v1';el('jevBaseUrl').dispatchEvent(new Event('input'));
check('port change clears key and requests reentry',!el('jevApiKey').value&&el('credentialStatus').textContent.includes('再入力'),true);
document.getElementById('test-result').textContent=JSON.stringify({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});
</script>`;
  return html.replace('<body>','<body>'+setup)
    .replace('src="endpoint-access.js"','src="../extension/endpoint-access.js"').replace('src="judgment.js"','src="../extension/judgment.js"')
    .replace('src="preference-io.js"','src="../extension/preference-io.js"')
    .replace('src="filter-profile.js"','src="../extension/filter-profile.js"').replace('src="filter-profile-ui.js"','src="../extension/filter-profile-ui.js"').replace('src="options.js"','src="../extension/options.js"')
    .replace('</body>',checks+'</body>');
};
