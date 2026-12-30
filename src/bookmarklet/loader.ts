declare const __LE_EDITOR_URL__: string;
declare const __LE_TIMEOUT_MS__: number;

(() => {
  const D = document;
  const DE = D.documentElement;
  const W = window as unknown as Record<string, any>;
  const CSP = 'securitypolicyviolation';
  const cur = D.getElementById('_le') as (HTMLElement & { _t?: () => void }) | null;
  if (cur?._t) return cur._t();

  const U = __LE_EDITOR_URL__;
  const ev = (t: EventTarget, e: string, f: any, rm?: number) =>
    (t as any)[(rm ? 'remove' : 'add') + 'EventListener'](e, f, rm ? undefined : { passive: true });
  const el = (t: string | 0, par?: Node | null, c?: string, x?: string): any => {
    const n = D.createElement(t || 'div');
    if (c) n.className = c;
    if (x) n.textContent = x;
    if (par) par.appendChild(n);
    return n;
  };
  const btn = (par: Node, x: string, fn: () => void, c?: string) => {
    const b = el('button', par, c, x);
    b.onclick = fn;
    return b;
  };

  let done = 0;
  let tid: any = 0;
  let toDir: ((w: string) => void) | undefined;

  const onCsp = (e: SecurityPolicyViolationEvent) => {
    if (W.__LE_LOADED__) return;
    const d = e.effectiveDirective || '';
    if (!done) {
      if ((e.blockedURI && U.includes(e.blockedURI)) || /script/i.test(d)) mini(d || 'csp');
    } else if (toDir && /frame|child|script|trusted/i.test(d)) {
      toDir(d);
    }
  };

  const mini = (why: string) => {
    if (done || W.__LE_LOADED__) return;
    done = 1;
    clearTimeout(tid);
    sc.remove();

    const h = el('x-le', DE) as HTMLElement & { _t?: () => void };
    h.id = '_le';
    h.style.cssText =
      'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:auto;touch-action:auto';

    const sp = (e: Event) => e.stopPropagation();
    const evs = 'touchstart touchmove touchend wheel pointerdown mousedown keydown'.split(' ');
    evs.forEach((e) => ev(h, e, sp));

    const EP = Event.prototype;
    const oPD = EP.preventDefault;
    const gPD = function (this: Event) {
      if (![W, D, DE, D.body].includes(this.currentTarget as any) || !this.composedPath().includes(h))
        return oPD.call(this);
    };
    EP.preventDefault = gPD;

    const r = h.attachShadow({ mode: 'open' });
    el(
      'style',
      r,
      '',
      '.w,.p,.h{display:flex}.w,.p,.e{background:#161616;color:#eee}.w{width:100vw;height:100dvh;font:13px sans-serif}.w,.e{overscroll-behavior:contain}.f,.p,.e,button{border:0}.f,.p,.e{min-width:0;min-height:0}.f{flex:1;background:#fff}.p{flex-direction:column;width:50%}.h{gap:4px;padding:4px;background:#222}button{background:#444;color:#fff;padding:5px 8px;font-size:12px;touch-action:manipulation}.a{background:#08c}.s{padding:3px 6px;background:#420;color:#fe9;font-size:11px}.e{flex:1;padding:6px;font:13px/1.4 monospace;resize:none;outline:0;overflow:auto;-webkit-overflow-scrolling:touch}.m1 .f,.m3 .p,.m2 .t,.m2 .s,.m2 .e{display:none}.m1 .p{flex:1}.m2 .p{position:fixed;right:6px;bottom:6px;width:auto;height:auto;border:1px solid #08c}@media(max-width:720px){.w{flex-direction:column}.p{width:100%;height:58%}}',
    );

    const w = el(0, r, 'w');
    const fr = el('iframe', w, 'f') as HTMLIFrameElement;
    const p = el(0, w, 'p');
    const hd = el(0, p, 'h');
    el('span', hd, '', 'LE').style.flex = '1';

    let ix = 0;
    let vm = 0;
    let dm = 0;
    let ls: HTMLStyleElement | null = null;
    let tm: any = 0;

    const sv = () => {
      w.className = dm ? 'w m1' : 'w' + ['', ' m1', ' m2'][vm];
    };
    h._t = () => {
      if (w.className === 'w m3') {
        if (vm > 1) vm = 0;
        sv();
      } else w.className = 'w m3';
    };

    btn(hd, 'View', () => {
      vm = (vm + 1) % 3;
      sv();
    });
    btn(hd, 'x', h._t);
    btn(hd, 'Exit', () => {
      ev(D, CSP, onCsp, 1);
      evs.forEach((e) => ev(h, e, sp, 1));
      EP.preventDefault = oPD;
      ls?.remove();
      h.remove();
    });

    const tb = el(0, p, 'h t');
    const sb = el(0, p, 's', 'Mini:' + why);
    const ta = el('textarea', p, 'e') as HTMLTextAreaElement;

    const join = (nodes: Element[]) => nodes.map((n) => n.textContent).join('\n').trim();
    const vals = [
      (D.body?.innerHTML || '').trim(),
      join([...D.querySelectorAll('style')]),
      join([...D.scripts].filter((n) => !n.src && (!n.type || /javascript|module/i.test(n.type)))),
    ];

    const bs = ['HTML', 'CSS', 'JS'].map((k, i) =>
      btn(
        tb,
        k,
        () => {
          ix = i;
          ta.value = vals[ix];
          bs.forEach((x, j) => (x.className = j === ix ? 'a' : ''));
        },
        i ? '' : 'a',
      ),
    );
    ta.value = vals[0];

    const enterDirect = (w2: string) => {
      if (dm) return;
      dm = 1;
      sv();
      sb.textContent = 'Direct:' + w2;
      ls = el('style', DE);
      ls!.textContent = vals[1];
    };
    toDir = enterDirect;

    const rn = () => {
      if (dm) {
        ls!.textContent = vals[1];
        return;
      }
      const c = vals[1].replace(/<\/style/gi, '<\\/style');
      const j = vals[2].replace(/<\/script/gi, '<\\/script');
      try {
        fr.srcdoc =
          '<base href="' +
          D.baseURI +
          '"><style>' +
          c +
          '</style>' +
          vals[0] +
          (j ? '<script>' + j + '<' + '/script>' : '');
      } catch {
        enterDirect('TT');
      }
    };

    ta.oninput = () => {
      vals[ix] = ta.value;
      clearTimeout(tm);
      if (dm) rn();
      else tm = setTimeout(rn, 250);
    };
    rn();
  };

  ev(D, CSP, onCsp);
  const sc = el('script') as HTMLScriptElement;
  sc.src = U;
  sc.onerror = () => mini('load');
  tid = setTimeout(() => {
    if (!W.__LE_LOADED__) mini('timeout');
  }, __LE_TIMEOUT_MS__);

  try {
    DE.appendChild(sc);
  } catch {
    mini('TT');
  }
})();
