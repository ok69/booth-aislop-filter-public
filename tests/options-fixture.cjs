'use strict';
// Exercise the actual settings document and listener code using storage mocks.
// The generated fixture is written only inside the test output folder.
module.exports = function optionsFixture(html) {
  const setup = `
<script>
window.chrome=window.chrome||{};const grants=[];let permissionAllowed=true;chrome.permissions={request:(p,cb)=>{grants.push(p);cb(permissionAllowed);},contains:(p,cb)=>cb(permissionAllowed)};
const fixtureSync={mode:'llm',backend:'laya',layaModel:'booth-personal-0123456789ab'};
const fixtureLocal={mirusigFilterProfiles:{active:"",profiles:[{schema:"mirusig-filter-profile-v1",name:"衣装・アバター探し",r6Threshold:19}]},manualLabels:{'1':{verdict:'show',source:'manual-restore'}},blockedShops:{A:1},blockedShopKeys:{"b.booth.pm":{name:"B",ts:2}}};
let syncWrites=0;
chrome.storage={onChanged:{addListener(){}},sync:{get:(d,cb)=>cb({...d,...fixtureSync}),set:(v,cb)=>{syncWrites++;Object.assign(fixtureSync,v);cb?.()}},local:{get:(d,cb)=>cb({...d,...fixtureLocal}),set:(v,cb)=>{Object.assign(fixtureLocal,v);cb?.()}}};
const fixtureCredentials={jevApiKey:'',llmApiKey:'',preferenceToken:''};chrome.runtime={sendMessage(m,cb){if(m.type==='credentialEditor'){cb({ok:true,credentials:{...fixtureCredentials}});return;}if(m.type==='credentialSave'){Object.assign(fixtureCredentials,m.credentials);if(m.config){syncWrites++;Object.assign(fixtureSync,m.config);}cb({ok:true});return;}if(m.type==='testChat'){window.replyChat=cb;return;}throw Error('external or manual request unexpected')}};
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
const voteOption=el('showPreferenceVotes'),oldSyncWrites=syncWrites;check('votes checkbox labelled, default off',voteOption?.type==='checkbox'&&!voteOption.checked&&!voteOption.disabled&&voteOption.labels.length===1,voteOption?.outerHTML);voteOption.click();check('opt-in settings writes local display only',fixtureLocal.showPreferenceVotes===true&&syncWrites===oldSyncWrites,fixtureLocal.showPreferenceVotes);voteOption.click();check('opt-out settings writes local false without touching vote store',fixtureLocal.showPreferenceVotes===false&&syncWrites===oldSyncWrites,fixtureLocal.showPreferenceVotes);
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

el('layaBaseUrl').value='https://remote.invalid/v1';el('layaBaseUrl').dispatchEvent(new Event('input'));
check('remote Laya destination explicit',el('layaDestination')?.textContent.includes('外部')&&el('layaDestination').textContent.includes('https://remote.invalid'),true);
check('chat probe clearly limited to model list',el('testChat').textContent.includes('一覧'),el('testChat').textContent);
(async()=>{
 permissionAllowed=true;
 el('llmApiKey').value='synthetic-chat';el('llmApiKey').dispatchEvent(new Event('input'));
 el('llmModel').value='old';el('testChat').click();
 el('llmModel').value='new';el('llmModel').dispatchEvent(new Event('input'));
 window.replyChat({ok:true,models:['old'],listed:true});
 check('late response cannot validate edited model',!el('statusChat').textContent,el('statusChat').textContent);
 el('testChat').click();window.replyChat({ok:true,models:['old'],listed:false});
 check('missing model does not prove failed inference',el('statusChat').textContent.includes('一覧にありません')&&el('statusChat').textContent.includes('判定は未確認'),el('statusChat').textContent);
 el('llmBaseUrl').value='https://next.invalid/';el('llmBaseUrl').dispatchEvent(new Event('input'));
 check('host change clears old result',!el('statusChat').textContent,el('statusChat').textContent);
 const P=BoothFilterProfile, host=el('mirusig-profile-options'), input=host.querySelector('textarea');
 const click=async doc=>{input.value=JSON.stringify(doc);host.querySelector('[data-profile-action=save]').click();await new Promise(r=>setTimeout(r,20));};
 host.querySelector("[data-profile-action=add-presets]").click();await new Promise(r=>setTimeout(r,40));check("adding presets keeps the existing setting and selection",fixtureLocal[P.KEY].profiles.length===13&&fixtureLocal[P.KEY].profiles[0].r6Threshold===19&&fixtureLocal[P.KEY].active==="",fixtureLocal[P.KEY].profiles.length);
 const original=P.validate({schema:P.SCHEMA,name:'my profile',r6Threshold:4,excludeKeywords:['test'],rules:{r1:false}});
 let prompts=[],accept=false;window.confirm=s=>{prompts.push(s);return accept;};
 await click(original);
 check('complete new profile saved directly',prompts.length===0&&P.active(fixtureLocal[P.KEY])?.r6Threshold===4,true);
 const before=JSON.stringify(fixtureLocal[P.KEY]), partial={schema:P.SCHEMA,name:original.name};
 await click(partial);
 check('cancel preserves same-name profile and active selection',JSON.stringify(fixtureLocal[P.KEY])===before&&prompts.length===1,prompts);
 check('preview lists defaults and removed criteria',prompts[0]?.includes('4 → 8')&&prompts[0]?.includes('R1')&&prompts[0]?.includes('除外語')&&prompts[0]?.includes('省略'),prompts);
 await click({...partial,name:'partial new'});
 check('incomplete new profile requires confirmation',prompts.length===2&&JSON.stringify(fixtureLocal[P.KEY])===before,true);
 accept=true;await click(partial);
 check('confirmed update applies normalized defaults',prompts.length===3&&P.active(fixtureLocal[P.KEY])?.r6Threshold===8,true);
})().catch(e=>check('profile exception',false,e.message)).finally(()=>{
document.getElementById('test-result').textContent=JSON.stringify({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});});
</script>`;
  return html.replace('<body>','<body>'+setup)
    .replace('src="endpoint-access.js"','src="../extension/endpoint-access.js"').replace('src="judgment.js"','src="../extension/judgment.js"')
    .replace('src="preference-io.js"','src="../extension/preference-io.js"')
    .replace('src="filter-profile.js"','src="../extension/filter-profile.js"').replace('src="filter-profile-ui.js"','src="../extension/filter-profile-ui.js"').replace('src="vote-display.js"','src="../extension/vote-display.js"').replace('src="options.js"','src="../extension/options.js"')
    .replace('</body>',checks+'</body>');
};
