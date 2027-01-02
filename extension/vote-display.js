// Local presentation preference shared by popup and settings. Never modifies votes.
(function(){
  "use strict";
  var field=document.getElementById("showPreferenceVotes");
  var status=document.getElementById("voteDisplayStatus");
  function read(){
    chrome.storage.local.get({showPreferenceVotes:false},function(value){
      if(chrome.runtime.lastError){status.textContent="投票表示の設定を読み込めませんでした。";status.hidden=false;return;}
      field.checked=value.showPreferenceVotes===true;field.disabled=false;
    });
  }
  if(chrome.storage.onChanged)chrome.storage.onChanged.addListener(function(changes,area){
    if(area==="local"&&changes.showPreferenceVotes)field.checked=changes.showPreferenceVotes.newValue===true;
  });
  field.addEventListener("change",function(){
    field.disabled=true;status.hidden=true;
    chrome.storage.local.set({showPreferenceVotes:field.checked},function(){
      if(chrome.runtime.lastError){status.textContent="投票表示の設定を保存できませんでした。";status.hidden=false;read();return;}
      field.disabled=false;
    });
  });
  read();
})();
