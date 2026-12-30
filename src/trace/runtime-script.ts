import { MESSAGE_CHANNEL, RUNTIME_CONFIG } from '../config';
import type { FrameId } from '../types';

/**
 * Generates the inline <script> trace runtime injected into the preview iframe's <head>
 * whenever Trace mode is enabled.
 * Includes:
 * - Safe serializer (WeakSet cycle detection, max depth 3, max 20 items/keys, DOM summary)
 * - Sliding-window rate limiter (prevents freeze on rAF/mousemove/infinite loops)
 * - Batched postMessage flushing (every 50ms)
 * - Call stack tracking (en/ex/er), variable/property write tracking (wr/wp/pa/pu), and console integration
 */
export function buildTraceRuntimeScript(frameId: FrameId): string {
  const ch = JSON.stringify(MESSAGE_CHANNEL);
  const fid = JSON.stringify(frameId);
  const winMs = RUNTIME_CONFIG.traceThrottleWindowMs;
  const maxPerWin = RUNTIME_CONFIG.traceMaxEventsPerWindow;
  const flushMs = RUNTIME_CONFIG.traceFlushIntervalMs;

  const code = `(function(){
  if(globalThis.__LE_T)return;
  var CH=${ch},FID=${fid},WIN_MS=${winMs},MAX_PER_WIN=${maxPerWin},FLUSH_MS=${flushMs};
  var seq=0,callSeq=0,stack=[],queue=[],throttled=0,winStart=0,winCount=0,flushTimer=0;

  function safeSer(v,d,seen){
    if(d===void 0)d=0;
    if(v===null)return "null";
    if(v===void 0)return "undefined";
    var t=typeof v;
    if(t==="string")return v.length>200?JSON.stringify(v.slice(0,200))+"...(+"+(v.length-200)+")":JSON.stringify(v);
    if(t==="number"||t==="boolean")return String(v);
    if(t==="bigint")return String(v)+"n";
    if(t==="symbol")return String(v);
    if(t==="function")return "[Function "+(v.name||"anonymous")+"]";
    try{
      if(v instanceof Error)return (v.name||"Error")+": "+(v.message||"");
      if(v instanceof Date)return "Date("+v.toISOString()+")";
      if(v instanceof RegExp)return String(v);
      if(typeof Element!=="undefined"&&v instanceof Element){
        var tag=v.tagName.toLowerCase();
        var id=v.id?"#"+v.id:"";
        var cls=(typeof v.className==="string"&&v.className.trim())?"."+v.className.trim().split(/\\s+/).slice(0,3).join("."):"";
        return "<"+tag+id+cls+">";
      }
      if(typeof Node!=="undefined"&&v instanceof Node)return "["+v.nodeName+"]";
      if(v===window)return "[Window]";
      if(v===document)return "[Document]";
    }catch(_){}
    if(d>=3)return Array.isArray(v)?"[Array("+v.length+")]":"[Object]";
    if(!seen)seen=new WeakSet();
    try{
      if(seen.has(v))return "[Circular]";
      seen.add(v);
    }catch(_){}
    try{
      if(Array.isArray(v)){
        var lim=Math.min(v.length,20),parts=[];
        for(var i=0;i<lim;i++)parts.push(safeSer(v[i],d+1,seen));
        if(v.length>20)parts.push("...+"+(v.length-20));
        return "["+parts.join(", ")+"]";
      }
      if(v instanceof Map)return "Map("+v.size+")";
      if(v instanceof Set)return "Set("+v.size+")";
      var keys=Object.keys(v),klim=Math.min(keys.length,20),op=[];
      for(var j=0;j<klim;j++){
        var k=keys[j],kv;
        try{kv=v[k];}catch(_e){kv="[Getter Error]";}
        op.push(k+": "+safeSer(kv,d+1,seen));
      }
      if(keys.length>20)op.push("...+"+(keys.length-20));
      return "{"+op.join(", ")+"}";
    }catch(_){
      return "[Unserializable]";
    }
  }

  function flush(){
    flushTimer=0;
    if(queue.length===0&&throttled===0)return;
    var batch=queue;
    var dropped=throttled;
    queue=[];
    throttled=0;
    try{
      var target=window.top||window.parent;
      if(target&&target!==window){
        target.postMessage({ch:CH,type:"trace-batch",frameId:FID,events:batch,throttled:dropped},"*");
      }
    }catch(_){}
  }

  function emit(ev){
    var now=Date.now();
    if(now-winStart>=WIN_MS){
      winStart=now;
      winCount=0;
    }
    if(winCount>=MAX_PER_WIN){
      throttled++;
      if(!flushTimer)flushTimer=setTimeout(flush,FLUSH_MS);
      return;
    }
    winCount++;
    ev.seq=++seq;
    ev.ts=now;
    ev.frameId=FID;
    queue.push(ev);
    if(queue.length>=80){
      if(flushTimer){clearTimeout(flushTimer);flushTimer=0;}
      flush();
    }else if(!flushTimer){
      flushTimer=setTimeout(flush,FLUSH_MS);
    }
  }

  function applyOp(prev,op,rhs){
    switch(op){
      case "=":return rhs;
      case "+=":return prev+rhs;
      case "-=":return prev-rhs;
      case "*=":return prev*rhs;
      case "/=":return prev/rhs;
      case "%=":return prev%rhs;
      case "**=":return Math.pow(prev,rhs);
      case "|=":return prev|rhs;
      case "&=":return prev&rhs;
      case "^=":return prev^rhs;
      case "<<=":return prev<<rhs;
      case ">>=":return prev>>rhs;
      case ">>>=":return prev>>>rhs;
      default:return rhs;
    }
  }

  var api={
    en:function(name,file,fileId,line,args){
      var id=++callSeq;
      var parent=stack.length?stack[stack.length-1].id:0;
      var depth=stack.length;
      stack.push({id:id,t0:(typeof performance!=="undefined"?performance.now():Date.now())});
      var sargs=[];
      if(args&&args.length){
        var lim=Math.min(args.length,8);
        for(var i=0;i<lim;i++)sargs.push(safeSer(args[i],0));
        if(args.length>8)sargs.push("...+"+(args.length-8));
      }
      emit({kind:"enter",callId:id,parentCallId:parent,depth:depth,name:name,file:file,fileId:fileId,line:line,args:sargs});
      return id;
    },
    ex:function(id,ret){
      var rec=null;
      for(var i=stack.length-1;i>=0;i--){
        if(stack[i].id===id){rec=stack.splice(i,1)[0];break;}
      }
      var dur=rec?Math.round(((typeof performance!=="undefined"?performance.now():Date.now())-rec.t0)*100)/100:0;
      emit({kind:"exit",callId:id,depth:stack.length,ret:safeSer(ret,0),durationMs:dur});
    },
    er:function(id,err){
      emit({kind:"error",callId:id,depth:stack.length,error:safeSer(err,0)});
    },
    wr:function(name,file,fileId,line,prev,next){
      emit({kind:"write",depth:stack.length,name:name,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return next;
    },
    wp:function(name,file,fileId,line,prev,retVal,next){
      emit({kind:"write",depth:stack.length,name:name,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return retVal;
    },
    pa:function(obj,prop,label,file,fileId,line,op,rhs){
      var prev=obj[prop];
      var next=applyOp(prev,op,rhs);
      obj[prop]=next;
      emit({kind:"write",depth:stack.length,name:label,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return next;
    },
    pu:function(obj,prop,label,file,fileId,line,op,prefix){
      var prev=obj[prop];
      var next=op==="++"?(prev+1):(prev-1);
      obj[prop]=next;
      emit({kind:"write",depth:stack.length,name:label,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return prefix?next:prev;
    }
  };

  globalThis.__LE_T=api;

  // Integrate console methods into unified timeline
  var levels=["log","warn","error","info"];
  for(var li=0;li<levels.length;li++){
    (function(lv){
      var orig=console[lv];
      if(typeof orig!=="function")return;
      console[lv]=function(){
        var msgs=[];
        for(var k=0;k<arguments.length;k++)msgs.push(safeSer(arguments[k],0));
        emit({kind:"console",depth:stack.length,level:lv,messages:msgs});
        return orig.apply(console,arguments);
      };
    })(levels[li]);
  }

  window.addEventListener("pagehide",flush);
})();`;

  return `<script data-le-internal="trace-runtime">${code.replace(/<\/(script)/gi, '<\\/$1')}</script>`;
}
