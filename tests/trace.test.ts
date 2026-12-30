import { describe, expect, it } from 'vitest';
import { instrumentJavaScript } from '../src/trace/instrumenter';
import { buildTraceRuntimeScript } from '../src/trace/runtime-script';
import { TraceStore } from '../src/trace/trace-store';
import type { TraceEvent } from '../src/types';

function createMockRuntime() {
  const events: TraceEvent[] = [];
  let seq = 0;
  let callSeq = 0;
  const stack: number[] = [];

  const api = {
    en(name: string, file: string, fileId: string, line: number, args: unknown[]) {
      const id = ++callSeq;
      const parentCallId = stack.length ? stack[stack.length - 1] : 0;
      stack.push(id);
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'enter',
        callId: id,
        parentCallId,
        depth: stack.length - 1,
        name,
        file,
        fileId,
        line,
        args: args.map((a) => JSON.stringify(a)),
      });
      return id;
    },
    ex(callId: number, ret: unknown) {
      stack.pop();
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'exit',
        callId,
        depth: stack.length,
        ret: JSON.stringify(ret),
        durationMs: 0.5,
      });
    },
    er(callId: number, err: unknown) {
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'error',
        callId,
        depth: stack.length,
        error: String(err),
      });
    },
    wr(name: string, file: string, fileId: string, line: number, prev: unknown, next: unknown) {
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'write',
        depth: stack.length,
        name,
        file,
        fileId,
        line,
        prev: JSON.stringify(prev),
        next: JSON.stringify(next),
      });
      return next;
    },
    wp(name: string, file: string, fileId: string, line: number, prev: unknown, retVal: unknown, next: unknown) {
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'write',
        depth: stack.length,
        name,
        file,
        fileId,
        line,
        prev: JSON.stringify(prev),
        next: JSON.stringify(next),
      });
      return retVal;
    },
    pa(obj: any, prop: any, label: string, file: string, fileId: string, line: number, op: string, rhs: any) {
      const prev = obj[prop];
      const next = op === '=' ? rhs : op === '+=' ? prev + rhs : rhs;
      obj[prop] = next;
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'write',
        depth: stack.length,
        name: label,
        file,
        fileId,
        line,
        prev: JSON.stringify(prev),
        next: JSON.stringify(next),
      });
      return next;
    },
    pu(obj: any, prop: any, label: string, file: string, fileId: string, line: number, op: string, prefix: boolean) {
      const prev = obj[prop];
      const next = op === '++' ? prev + 1 : prev - 1;
      obj[prop] = next;
      events.push({
        seq: ++seq,
        ts: Date.now(),
        frameId: 'top',
        kind: 'write',
        depth: stack.length,
        name: label,
        file,
        fileId,
        line,
        prev: JSON.stringify(prev),
        next: JSON.stringify(next),
      });
      return prefix ? next : prev;
    },
  };

  return { api, events };
}

describe('Phase 4: JS AST instrumentation', () => {
  it('traces nested function calls, arrow functions, writes, postfix++, and member updates accurately', () => {
    const src = `
      function double(n) { return n * 2; }
      const compute = (x) => {
        let total = 1;
        total += double(x);
        const before = total++;
        const state = { count: 10 };
        state.count += 5;
        const propBefore = state.count++;
        return { total, before, count: state.count, propBefore };
      };
      __out.value = compute(4);
    `;

    const res = instrumentJavaScript(src, {
      fileName: 'app.js',
      fileId: 'f2',
      isModule: false,
      frameId: 'top',
    });
    expect(res.warning).toBeUndefined();

    const { api, events } = createMockRuntime();
    const box = { value: null as unknown };
    const runner = new Function('__LE_T', '__out', res.code);
    runner(api, box);
    const out = box.value;

    // Exact runtime semantics preserved (including postfix return values!)
    expect(out).toEqual({ total: 10, before: 9, count: 16, propBefore: 15 });

    const store = new TraceStore();
    store.ingest(events);
    const tree = store.buildCallTree();
    expect(tree.length).toBe(1);
    expect(tree[0].name).toBe('compute');
    expect(tree[0].file).toBe('app.js');
    expect(tree[0].children.length).toBe(1);
    expect(tree[0].children[0].name).toBe('double');
    expect(tree[0].children[0].ret).toBe('8');

    const writes = store.getWriteEvents();
    expect(writes.some((w) => w.name === 'total' && w.prev === '1' && w.next === '9')).toBe(true);
    expect(writes.some((w) => w.name === 'total' && w.prev === '9' && w.next === '10')).toBe(true);
    expect(writes.some((w) => w.name === 'state.count' && w.prev === '10' && w.next === '15')).toBe(true);
    expect(writes.some((w) => w.name === 'state.count' && w.prev === '15' && w.next === '16')).toBe(true);
  });

  it('preserves async/await, derived class constructors (super), and generators', async () => {
    const src = `
      class Base {
        constructor(v) { this.v = v; }
      }
      class Child extends Base {
        constructor(v) {
          super(v);
          this.doubled = v * 2;
        }
        async fetchAdded(delta) {
          let x = await Promise.resolve(this.doubled);
          x += await Promise.resolve(delta);
          return x;
        }
      }
      function* gen() {
        yield 1;
        yield 2;
      }
      const c = new Child(5);
      const seq = [...gen()];
      __out.value = c.fetchAdded(3).then(val => ({ val, seq }));
    `;

    const res = instrumentJavaScript(src, {
      fileName: 'async-class.js',
      fileId: 'f3',
      isModule: false,
      frameId: 'top',
    });
    expect(res.warning).toBeUndefined();

    const { api, events } = createMockRuntime();
    const box = { value: null as Promise<unknown> | null };
    const runner = new Function('__LE_T', '__out', res.code);
    runner(api, box);
    const result = await box.value;
    expect(result).toEqual({ val: 13, seq: [1, 2] });
    expect(events.some((e) => e.kind === 'enter' && e.name === 'Child.fetchAdded')).toBe(true);
    expect(events.some((e) => e.kind === 'enter' && e.name === 'Child.constructor')).toBe(true);
  });

  it('supports ES Module syntax (import / export) without breaking declarations', () => {
    const esm = `
      import { foo } from './foo.js';
      export const multiply = (a, b) => a * b;
      export default function run(x) {
        return multiply(foo(x), 2);
      }
    `;
    const res = instrumentJavaScript(esm, {
      fileName: 'mod.js',
      fileId: 'f4',
      isModule: true,
      frameId: 'top',
    });
    expect(res.warning).toBeUndefined();
    expect(res.code).toMatch(/import\s*\{\s*foo\s*\}\s*from\s*'(\.\/foo\.js)'/);
    expect(res.code).toContain('export const multiply');
    expect(res.code).toContain('export default function run');
  });

  it('falls back to original code with a warning on syntax error', () => {
    const broken = 'function nope( { return 1;';
    const res = instrumentJavaScript(broken, {
      fileName: 'broken.js',
      fileId: 'f5',
      isModule: false,
      frameId: 'top',
    });
    expect(res.code).toBe(broken);
    expect(res.warning).toContain('broken.js');
  });

  it('enforces ring buffer maxEvents limit in TraceStore', () => {
    const store = new TraceStore(5);
    const batch: TraceEvent[] = Array.from({ length: 8 }, (_, i) => ({
      seq: i + 1,
      ts: i,
      frameId: 'top',
      kind: 'console',
      depth: 0,
      level: 'log',
      messages: [`msg-${i}`],
    }));
    store.ingest(batch, 12);
    expect(store.events.length).toBe(5);
    expect(store.events[0].seq).toBe(4);
    expect(store.throttledTotal).toBe(12);
  });

  it('skips for-loop counter updates, supports Calls-only mode, and auto-skips oversized files', () => {
    const loopSrc = 'function sum(n){ let s=0; for(let i=0;i<n;i++){ s+=i; } return s; }';
    const full = instrumentJavaScript(loopSrc, {
      fileName: 'loop.js',
      fileId: 'f1',
      isModule: false,
      frameId: 'top',
      traceWrites: true,
    });
    // `i++` in for-header must NOT be wrapped with __LE_T.wp
    expect(full.code).not.toContain('__LE_T.wp("i"');

    const callsOnly = instrumentJavaScript(loopSrc, {
      fileName: 'loop.js',
      fileId: 'f1',
      isModule: false,
      frameId: 'top',
      traceWrites: false,
    });
    expect(callsOnly.code).toContain('__LE_T.en("sum"');
    expect(callsOnly.code).not.toContain('__LE_T.wr(');

    const huge = 'const x = 1;\n'.repeat(15000);
    const skipped = instrumentJavaScript(huge, {
      fileName: 'vendor.js',
      fileId: 'f9',
      isModule: false,
      frameId: 'top',
    });
    expect(skipped.code).toBe(huge);
    expect(skipped.warning).toContain('auto-skipped');
  });

  it('runtime safeSer handles huge TypedArrays and hot loops without freezing', () => {
    const scriptTag = buildTraceRuntimeScript('top');
    const innerCode = scriptTag.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');

    // Run runtime script cleanly in a fresh globalThis.__LE_T slot
    delete (globalThis as Record<string, unknown>).__LE_T;
    new Function(innerCode)();
    const runtime = (globalThis as Record<string, any>).__LE_T;
    expect(runtime).toBeDefined();

    const t0 = performance.now();
    const bigBuf = new Uint8Array(200_000);
    const serBuf = runtime._safeSer(bigBuf, 0);
    expect(serBuf).toBe('Uint8Array(200000B)');

    const circ: Record<string, unknown> = { a: 1 };
    circ.self = circ;
    expect(runtime._safeSer(circ, 0)).toContain('[Circular]');

    // Simulate a 20,000-iteration hot loop with huge objects — must finish almost instantaneously
    for (let i = 0; i < 20_000; i++) {
      runtime.wr('buf', 'hot.js', 'f1', 1, bigBuf, bigBuf);
    }
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(200);

    delete (globalThis as Record<string, unknown>).__LE_T;
  });
});
