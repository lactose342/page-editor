import { MESSAGE_CHANNEL, RUNTIME_CONFIG } from '../config';
import type { FrameId } from '../types';

/**
 * Generates the inline <script> trace runtime injected into the preview iframe's <head>
 * whenever Trace mode is enabled.
 * Anti-freeze design:
 * 1. Throttle & hard per-run cap checked BEFORE any serialization or stack allocation.
 * 2. Fast bitwise skip counter so throttled hot loops avoid even Date.now() overhead.
 * 3. O(1) safe serializer: handles TypedArrays/ArrayBuffers/DOM/Events without Object.keys(),
 *    and breaks for..in loops at 12 keys with max depth 2.
 * 4. Batched postMessage flushing every 120ms.
 */
export function buildTraceRuntimeScript(frameId: FrameId): string {
  const ch = JSON.stringify(MESSAGE_CHANNEL);
  const fid = JSON.stringify(frameId);
  const winMs = RUNTIME_CONFIG.traceThrottleWindowMs;
  const maxPerWin = Math.min(RUNTIME_CONFIG.traceMaxEventsPerWindow, 80);
  const maxTotal = RUNTIME_CONFIG.traceMaxEvents;
  const flushMs = 120;

  const code = `(function(){
  if(globalThis.__LE_T)return;
  var CH=${ch},FID=${fid},WIN_MS=${winMs},MAX_PER_WIN=${maxPerWin},MAX_TOTAL=${maxTotal},FLUSH_MS=${flushMs};
  var seq=0,callSeq=0,stack=[],queue=[],throttled=0,winStart=0,winCount=0,skipTicks=0,capped=false,flushTimer=0;
  var hasOwn=Object.prototype.hasOwnProperty;

  function scheduleFlush(){
    if(!flushTimer)flushTimer=setTimeout(flush,FLUSH_MS);
  }

  function allow(){
    if(capped){
      throttled++;
      if((throttled&255)===1)scheduleFlush();
      return false;
    }
    if(seq>=MAX_TOTAL){
      capped=true;
      throttled++;
      scheduleFlush();
      return false;
    }
    if(winCount>=MAX_PER_WIN){
      throttled++;
      if((++skipTicks&63)!==0)return false;
      var now=Date.now();
      if(now-winStart<WIN_MS){
        scheduleFlush();
        return false;
      }
      winStart=now;
      winCount=0;
      skipTicks=0;
    }else if(winCount===0){
      winStart=Date.now();
    }
    winCount++;
    return true;
  }

  function safeSer(v,d,seen){
    if(d===void 0)d=0;
    if(v===null)return "null";
    if(v===void 0)return "undefined";
    var t=typeof v;
    if(t==="string")return v.length>120?JSON.stringify(v.slice(0,120))+"...(+"+(v.length-120)+")":JSON.stringify(v);
    if(t==="number"||t==="boolean")return String(v);
    if(t==="bigint")return String(v)+"n";
    if(t==="symbol")return String(v);
    if(t==="function")return "[fn "+(v.name||"anon")+"]";
    try{
      if(v===window)return "[Window]";
      if(v===document)return "[Document]";
      if(v instanceof Error)return (v.name||"Error")+": "+(v.message||"");
      if(v instanceof Date)return "Date("+v.toISOString()+")";
      if(v instanceof RegExp)return String(v);
      if(v instanceof Promise)return "[Promise]";
      if(typeof Event!=="undefined"&&v instanceof Event)return "[Event "+v.type+"]";
      if(ArrayBuffer.isView(v))return (v.constructor?v.constructor.name:"TypedArray")+"("+v.byteLength+"B)";
      if(v instanceof ArrayBuffer)return "ArrayBuffer("+v.byteLength+"B)";
      if(v instanceof Map)return "Map("+v.size+")";
      if(v instanceof Set)return "Set("+v.size+")";
      if(typeof Element!=="undefined"&&v instanceof Element){
        var tag=v.tagName.toLowerCase();
        var id=v.id?"#"+v.id:"";
        var cls=(typeof v.className==="string"&&v.className.trim())?"."+v.className.trim().split(/\\s+/).slice(0,2).join("."):"";
        return "<"+tag+id+cls+">";
      }
      if(typeof Node!=="undefined"&&v instanceof Node)return "["+v.nodeName+"]";
      if(typeof v.length==="number"&&typeof v.item==="function"){
        return "["+(v.constructor?v.constructor.name:"List")+"("+v.length+")]";
      }
    }catch(_){return "[HostObj]";}
    if(d>=2)return Array.isArray(v)?"[Array("+v.length+")]":"[Object]";
    if(!seen)seen=new WeakSet();
    try{
      if(seen.has(v))return "[Circular]";
      seen.add(v);
    }catch(_){}
    try{
      if(Array.isArray(v)){
        var lim=Math.min(v.length,12),parts=[];
        for(var i=0;i<lim;i++)parts.push(safeSer(v[i],d+1,seen));
        if(v.length>12)parts.push("...+"+(v.length-12));
        return "["+parts.join(", ")+"]";
      }
      var op=[],cnt=0,more=false;
      for(var k in v){
        if(!hasOwn.call(v,k))continue;
        if(cnt>=12){more=true;break;}
        cnt++;
        var kv;
        try{kv=v[k];}catch(_e){kv="[GetterErr]";}
        op.push(k+": "+safeSer(kv,d+1,seen));
      }
      if(more)op.push("...");
      return "{"+op.join(", ")+"}";
    }catch(_){
      return "[Object]";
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
        target.postMessage({ch:CH,type:"trace-batch",frameId:FID,events:batch,throttled:dropped,capped:capped},"*");
      }
    }catch(_){}
  }

  function pushEv(ev){
    ev.seq=++seq;
    ev.ts=Date.now();
    ev.frameId=FID;
    queue.push(ev);
    if(queue.length>=120){
      if(flushTimer){clearTimeout(flushTimer);flushTimer=0;}
      flush();
    }else{
      scheduleFlush();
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
      if(stack.length>=64||!allow())return 0;
      var id=++callSeq;
      var parent=stack.length?stack[stack.length-1].id:0;
      var depth=stack.length;
      stack.push({id:id,t0:(typeof performance!=="undefined"?performance.now():Date.now())});
      var sargs=[];
      if(args&&args.length){
        var lim=Math.min(args.length,6);
        for(var i=0;i<lim;i++)sargs.push(safeSer(args[i],0));
        if(args.length>6)sargs.push("...+"+(args.length-6));
      }
      pushEv({kind:"enter",callId:id,parentCallId:parent,depth:depth,name:name,file:file,fileId:fileId,line:line,args:sargs});
      return id;
    },
    ex:function(id,ret){
      if(!id)return;
      var rec=null;
      for(var i=stack.length-1;i>=0;i--){
        if(stack[i].id===id){rec=stack.splice(i,1)[0];break;}
      }
      var dur=rec?Math.round(((typeof performance!=="undefined"?performance.now():Date.now())-rec.t0)*100)/100:0;
      pushEv({kind:"exit",callId:id,depth:stack.length,ret:safeSer(ret,0),durationMs:dur});
    },
    er:function(id,err){
      if(!id)return;
      pushEv({kind:"error",callId:id,depth:stack.length,error:safeSer(err,0)});
    },
    wr:function(name,file,fileId,line,prev,next){
      if(!allow())return next;
      pushEv({kind:"write",depth:stack.length,name:name,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return next;
    },
    wp:function(name,file,fileId,line,prev,retVal,next){
      if(!allow())return retVal;
      pushEv({kind:"write",depth:stack.length,name:name,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return retVal;
    },
    pa:function(obj,prop,label,file,fileId,line,op,rhs){
      var prev=obj[prop];
      var next=applyOp(prev,op,rhs);
      obj[prop]=next;
      if(!allow())return next;
      pushEv({kind:"write",depth:stack.length,name:label,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return next;
    },
    pu:function(obj,prop,label,file,fileId,line,op,prefix){
      var prev=obj[prop];
      var next=op==="++"?(prev+1):(prev-1);
      obj[prop]=next;
      if(!allow())return prefix?next:prev;
      pushEv({kind:"write",depth:stack.length,name:label,file:file,fileId:fileId,line:line,prev:safeSer(prev,0),next:safeSer(next,0)});
      return prefix?next:prev;
    },
    _safeSer:safeSer
  };

  globalThis.__LE_T=api;

  // Integrate console methods into unified timeline
  var levels=["log","warn","error","info"];
  for(var li=0;li<levels.length;li++){
    (function(lv){
      var orig=console[lv];
      if(typeof orig!=="function")return;
      console[lv]=function(){
        if(allow()){
          var msgs=[];
          var lim=Math.min(arguments.length,8);
          for(var k=0;k<lim;k++)msgs.push(safeSer(arguments[k],0));
          pushEv({kind:"console",depth:stack.length,level:lv,messages:msgs});
        }
        return orig.apply(console,arguments);
      };
    })(levels[li]);
  }

  window.addEventListener("pagehide",flush);
})();`;

  return `<script data-le-internal="trace-runtime">${code.replace(/<\/(script)/gi, '<\\/$1')}</script>`;
}
