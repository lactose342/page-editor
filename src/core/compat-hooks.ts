import { MESSAGE_CHANNEL } from '../config';

/**
 * Generates the inline <script> injected at the start of <head> inside every compiled srcdoc iframe.
 * - Preserves URL static methods via `class extends URL`
 * - Falls back `about:` / `"null"` / `""` base arguments to `document.baseURI`
 * - Neutralizes `history.pushState` / `history.replaceState` SecurityError in srcdoc
 * - Forwards runtime `error` and `unhandledrejection` to top editor via postMessage
 */
export function buildCompatHookScript(frameId: string): string {
  const safeFrameId = JSON.stringify(frameId);
  const channel = JSON.stringify(MESSAGE_CHANNEL);
  const code = `(function(){
  var CH=${channel},FID=${safeFrameId};
  function sendErr(m){
    try{
      var t=window.top||window.parent;
      if(t&&t!==window)t.postMessage({ch:CH,type:"error",frameId:FID,message:String(m)},"*");
    }catch(_){}
  }
  window.addEventListener("error",function(e){
    var loc=e.filename?(" ("+e.filename+":"+(e.lineno||0)+")"):"";
    sendErr((e.message||"Script error")+loc);
  });
  window.addEventListener("unhandledrejection",function(e){
    var r=e.reason;
    sendErr("UnhandledRejection: "+(r&&r.stack?r.stack:String(r)));
  });
  try{
    var noop=function(){};
    history.pushState=noop;
    history.replaceState=noop;
  }catch(_){}
  try{
    var NativeURL=URL;
    class PatchedURL extends NativeURL{
      constructor(u,b){
        if(b===void 0){super(u);return;}
        var bs=b==null?"":String(b);
        var base=document.baseURI;
        if((bs===""||bs==="null"||/^about:/i.test(bs))&&base&&!/^about:/i.test(base)){
          super(u,base);
        }else{
          super(u,b);
        }
      }
    }
    URL=PatchedURL;
  }catch(_){}
})();`;
  return `<script data-le-internal="compat">${code.replace(/<\/(script)/gi, '<\\/$1')}</script>`;
}
