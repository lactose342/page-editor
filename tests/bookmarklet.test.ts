import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EDITOR_CONFIG } from '../editor.config';
import { TracePanelView } from '../src/ui/trace-panel';

describe('Phase 5: CSP-fallback bookmarklet artifact', () => {
  it('generates dist/bookmarklet.txt within 3,500 chars and strictly ASCII-only', () => {
    const filePath = resolve(process.cwd(), 'dist/bookmarklet.txt');
    const content = readFileSync(filePath, 'utf8');

    expect(content.startsWith('javascript:')).toBe(true);
    expect(content.length).toBeLessThanOrEqual(EDITOR_CONFIG.bookmarkletMaxChars);
    expect(/^[\x20-\x7E]+$/.test(content)).toBe(true);
  });

  it('launches Shadow DOM mini fallback on script error and cleans up on Exit', () => {
    const filePath = resolve(process.cwd(), 'dist/bookmarklet.txt');
    const content = readFileSync(filePath, 'utf8');
    const jsCode = content.slice('javascript:'.length);

    document.body.innerHTML = '<div id="demo">Hello</div>';
    const style = document.createElement('style');
    style.textContent = '#demo { color: green; }';
    document.head.appendChild(style);

    // Intercept script append so happy-dom doesn't try a real network DNS lookup
    let capturedScript: HTMLScriptElement | null = null;
    const origAppend = document.documentElement.appendChild.bind(document.documentElement);
    const spyAppend = (node: Node): Node => {
      if (node instanceof HTMLScriptElement && node.src.includes('live-editor.js')) {
        capturedScript = node;
        return node;
      }
      return origAppend(node);
    };
    document.documentElement.appendChild = spyAppend as typeof document.documentElement.appendChild;

    try {
      // Execute bookmarklet loader
      new Function(jsCode)();
      expect(capturedScript).not.toBeNull();

      // Simulate CSP/network load error
      capturedScript!.onerror?.(new Event('error'));
    } finally {
      document.documentElement.appendChild = origAppend;
    }

    const host = document.getElementById('_le') as (HTMLElement & { _t?: () => void }) | null;
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).not.toBeNull();

    // Verify toggle works without destroying host
    host?._t?.();
    const shell = host?.shadowRoot?.querySelector('.w');
    expect(shell?.className).toContain('m3');
    host?._t?.();
    expect(shell?.className).not.toContain('m3');

    // Click Exit button and confirm full cleanup
    const exitBtn = Array.from(host?.shadowRoot?.querySelectorAll('button') || []).find(
      (b) => b.textContent === 'Exit',
    );
    expect(exitBtn).toBeDefined();
    exitBtn?.click();
    expect(document.getElementById('_le')).toBeNull();
  });
});

describe('TracePanelView formatting', () => {
  it('renders [functionName] on the left and right-aligned filename.js [line] on the right', () => {
    const panel = new TracePanelView({ onToggleCapture: () => {} });
    let jumped: { file: string; line: number } | null = null;
    panel.setOnJumpToLocation((file, line) => {
      jumped = { file, line };
    });

    panel.store.ingest([
      {
        seq: 1,
        ts: 1000,
        frameId: 'top',
        kind: 'enter',
        callId: 1,
        parentCallId: 0,
        depth: 0,
        name: 'calcDiscount',
        file: 'minified-sample.js',
        fileId: 'f2',
        line: 14,
        args: ['120', '5'],
      },
      {
        seq: 2,
        ts: 1001,
        frameId: 'top',
        kind: 'exit',
        callId: 1,
        depth: 0,
        ret: '510',
        durationMs: 0.42,
      },
    ]);

    // Trigger synchronous render via filter input handler
    const input = panel.element.querySelector<HTMLInputElement>('.le-trace-filter');
    input?.dispatchEvent(new Event('input'));

    const fnEl = panel.element.querySelector('.le-trace-fn');
    const locEl = panel.element.querySelector<HTMLElement>('.le-trace-loc');
    expect(fnEl?.textContent).toBe('[calcDiscount]');
    expect(locEl?.textContent).toBe('minified-sample.js [14]');

    locEl?.click();
    expect(jumped).toEqual({ file: 'minified-sample.js', line: 14 });
  });
});
