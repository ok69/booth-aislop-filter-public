'use strict';
module.exports=function popupFixture(html){
  const setup=`<script>
window.chrome=window.chrome||{};const values={},watchers=[],messages=[];
chrome.runtime={lastError:null,openOptionsPage(){}};
chrome.tabs={query:(opts,cb)=>cb([{id:1}]),sendMessage:(id,msg,cb)=>{messages.push(msg.type);cb({total:3,hidden:1,borderline:0,enabled:true,mode:"heuristic",backend:"jev",modelConfigured:false})}};
chrome.storage={onChanged:{addListener:fn=>watchers.push(fn)},local:{get:(d,cb)=>cb({...d,...values}),set:(v,cb)=>{const delta={};for(const [k,n] of Object.entries(v))delta[k]={oldValue:values[k],newValue:n};Object.assign(values,v);watchers.forEach(fn=>fn(delta,"local"));cb?.()}}};
</script>`;
  const checks=`<pre id="test-result">pending</pre><script>
const tests=[],check=(n,p,a)=>tests.push({n,pass:!!p,actual:a}),field=document.getElementById("showPreferenceVotes");
check("popup exposes native labelled checkbox default off",field?.type==="checkbox"&&!field.checked&&!field.disabled&&field.labels.length===1,field?.outerHTML);
field.click();check("popup opt-in persists only local display setting",values.showPreferenceVotes===true&&Object.keys(values).length===1&&messages.join(",")==="getStats",values);
field.click();check("popup opt-out saves false, no inference or vote message",values.showPreferenceVotes===false&&messages.join(",")==="getStats",messages);
chrome.storage.local.set({showPreferenceVotes:true});check("change in another settings page updates popup",field.checked,field.checked);
document.getElementById("test-result").textContent=JSON.stringify({passed:tests.filter(t=>t.pass).length,total:tests.length,tests});
</script>`;
 return html.replace('<body>','<body>'+setup).replace('src="vote-display.js"','src="../extension/vote-display.js"').replace('src="popup.js"','src="../extension/popup.js"').replace('</body>',checks+'</body>');
};
