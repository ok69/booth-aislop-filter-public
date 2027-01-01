// Endpoint selection: exact HTTPS host grants; HTTP is loopback only.
(function(root){
  "use strict";
  function pattern(base){
    try{
      var u=new URL(base);
      if(u.username||u.password||u.search||u.hash||!u.hostname||u.hostname.includes("*"))return null;
      if(u.protocol==="https:")return "https://"+u.hostname+"/*";
      if(u.protocol==="http:"&&["127.0.0.1","localhost"].includes(u.hostname))return "http://"+u.hostname+"/*";
    }catch{}
    return null;
  }
  function loopback(p){return p==="http://127.0.0.1/*"||p==="http://localhost/*";}
  function check(base,chrome,method,done){
    var p=pattern(base);
    if(!p){done(false);return;}
    if(loopback(p)){done(true);return;}
    if(!chrome.permissions||typeof chrome.permissions[method]!=="function"){done(false);return;}
    try{chrome.permissions[method]({origins:[p]},function(granted){done(!!granted&&!(chrome.runtime&&chrome.runtime.lastError));});}
    catch{done(false);}
  }
  root.BoothEndpointAccess={origin:function(base){return pattern(base)?new URL(base).origin:"";},pattern:pattern,requestFor:function(base,chrome,done){check(base,chrome,"request",done);},hasFor:function(base,chrome,done){check(base,chrome,"contains",done);}};
  if(typeof module!=="undefined"&&module.exports)module.exports=root.BoothEndpointAccess;
})(typeof globalThis!=="undefined"?globalThis:this);
