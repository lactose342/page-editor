import type { FrameId, TraceCallNode, TraceEvent } from '../types';
import { TraceStore } from '../trace/trace-store';

type TraceSubTab = 'calls' | 'watch' | 'timeline';

export interface TracePanelOptions {
  onToggleCapture: (enabled: boolean) => void;
}

export class TracePanelView {
  public readonly element: HTMLElement;
  public readonly store = new TraceStore();

  private readonly btnCapture: HTMLButtonElement;
  private readonly btnPause: HTMLButtonElement;
  private readonly filterInput: HTMLInputElement;
  private readonly statusText: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly tabButtons = new Map<TraceSubTab, HTMLButtonElement>();
  private readonly collapsedCalls = new Set<string>();

  private activeSubTab: TraceSubTab = 'calls';
  private filterQuery = '';
  private captureEnabled = false;
  private renderScheduled = false;
  private jumpCallback?: (fileName: string, line: number, fileId?: string, frameId?: FrameId) => void;

  constructor(options: TracePanelOptions) {
    this.element = document.createElement('div');
    this.element.className = 'le-trace-panel';

    const controls = document.createElement('div');
    controls.className = 'le-trace-controls';

    this.btnCapture = document.createElement('button');
    this.btnCapture.type = 'button';
    this.btnCapture.className = 'le-btn';
    this.btnCapture.textContent = 'Trace: OFF';
    this.btnCapture.onclick = () => {
      options.onToggleCapture(!this.captureEnabled);
    };

    this.btnPause = document.createElement('button');
    this.btnPause.type = 'button';
    this.btnPause.className = 'le-btn';
    this.btnPause.textContent = 'Pause';
    this.btnPause.onclick = () => {
      this.store.paused = !this.store.paused;
      this.btnPause.textContent = this.store.paused ? 'Resume' : 'Pause';
      this.btnPause.classList.toggle('le-btn-active', this.store.paused);
      this.updateStatus();
    };

    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'le-btn';
    btnClear.textContent = 'Clear';
    btnClear.onclick = () => this.clear();

    const subTabsWrap = document.createElement('div');
    subTabsWrap.className = 'le-trace-tabs';
    const defs: Array<{ id: TraceSubTab; label: string }> = [
      { id: 'calls', label: 'Calls' },
      { id: 'watch', label: 'Watch' },
      { id: 'timeline', label: 'All' },
    ];
    for (const def of defs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'le-trace-subtab' + (def.id === this.activeSubTab ? ' is-active' : '');
      b.textContent = def.label;
      b.onclick = () => {
        this.activeSubTab = def.id;
        for (const [k, btn] of this.tabButtons.entries()) {
          btn.classList.toggle('is-active', k === def.id);
        }
        this.renderNow();
      };
      this.tabButtons.set(def.id, b);
      subTabsWrap.appendChild(b);
    }

    this.filterInput = document.createElement('input');
    this.filterInput.type = 'search';
    this.filterInput.className = 'le-trace-filter';
    this.filterInput.placeholder = 'Filter fn / var / file...';
    this.filterInput.oninput = () => {
      this.filterQuery = this.filterInput.value.trim().toLowerCase();
      this.renderNow();
    };

    controls.append(this.btnCapture, this.btnPause, btnClear, subTabsWrap, this.filterInput);

    const statusBar = document.createElement('div');
    statusBar.className = 'le-trace-status';
    this.statusText = document.createElement('span');
    this.statusText.textContent = 'Trace is OFF. Enable Trace to instrument JS and inspect calls & variable writes.';
    statusBar.appendChild(this.statusText);

    this.listEl = document.createElement('div');
    this.listEl.className = 'le-trace-list';

    this.element.append(controls, statusBar, this.listEl);
  }

  public setOnJumpToLocation(
    cb: (fileName: string, line: number, fileId?: string, frameId?: FrameId) => void,
  ): void {
    this.jumpCallback = cb;
  }

  public setCaptureEnabled(enabled: boolean): void {
    this.captureEnabled = enabled;
    this.btnCapture.textContent = enabled ? 'Trace: ON' : 'Trace: OFF';
    this.btnCapture.classList.toggle('le-btn-primary', enabled);
    this.updateStatus();
  }

  public ingest(events: TraceEvent[], throttledCount: number): void {
    this.store.ingest(events, throttledCount);
    this.scheduleRender();
  }

  public clear(): void {
    this.store.clear();
    this.collapsedCalls.clear();
    this.renderNow();
  }

  private scheduleRender(): void {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.renderNow();
    });
  }

  private updateStatus(): void {
    const count = this.store.events.length;
    const parts = [
      this.captureEnabled ? 'Capturing' : 'Trace OFF',
      this.store.paused ? 'PAUSED' : '',
      `Events: ${count}/${this.store.maxEvents}`,
      this.store.throttledTotal > 0 ? `Throttled: ${this.store.throttledTotal}` : '',
    ].filter(Boolean);
    this.statusText.textContent = parts.join(' | ');
  }

  private matchesFilter(text: string): boolean {
    if (!this.filterQuery) return true;
    return text.toLowerCase().includes(this.filterQuery);
  }

  private makeLocationTag(file: string, line: number, fileId?: string, frameId?: FrameId): HTMLElement {
    const loc = document.createElement('span');
    loc.className = 'le-trace-loc';
    loc.textContent = `${file} [${line}]`;
    loc.title = `Jump to ${file} line ${line}`;
    loc.onclick = (e) => {
      e.stopPropagation();
      this.jumpCallback?.(file, line, fileId, frameId);
    };
    return loc;
  }

  private renderNow(): void {
    this.updateStatus();
    this.listEl.innerHTML = '';
    const frag = document.createDocumentFragment();

    if (this.activeSubTab === 'calls') {
      const roots = this.store.buildCallTree();
      for (const root of roots) {
        this.renderCallNode(root, 0, frag);
      }
    } else if (this.activeSubTab === 'watch') {
      const writes = this.store.getWriteEvents();
      for (const ev of writes) {
        const hay = `${ev.name || ''} ${ev.file || ''} ${ev.prev || ''} ${ev.next || ''}`;
        if (!this.matchesFilter(hay)) continue;
        frag.appendChild(this.renderWriteRow(ev));
      }
    } else {
      const timeline = this.store.getTimelineEvents();
      for (const ev of timeline) {
        const hay = `${ev.name || ''} ${ev.file || ''} ${ev.prev || ''} ${ev.next || ''} ${(ev.messages || []).join(' ')} ${ev.error || ''}`;
        if (!this.matchesFilter(hay)) continue;
        frag.appendChild(this.renderTimelineRow(ev));
      }
    }

    if (frag.childNodes.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '16px 12px';
      empty.style.color = '#64748b';
      empty.textContent = this.captureEnabled
        ? 'No trace events matched yet. Interact with the preview or click Run.'
        : 'Click "Trace: OFF" above to enable AST instrumentation and capture function calls & variable changes.';
      frag.appendChild(empty);
    }

    this.listEl.appendChild(frag);
  }

  private nodeMatchesSubtree(node: TraceCallNode): boolean {
    if (!this.filterQuery) return true;
    const selfHay = `${node.name} ${node.file} ${node.args.join(' ')} ${node.ret || ''} ${node.error || ''}`;
    if (this.matchesFilter(selfHay)) return true;
    return node.children.some((c) => this.nodeMatchesSubtree(c));
  }

  private renderCallNode(node: TraceCallNode, depth: number, out: DocumentFragment): void {
    if (!this.nodeMatchesSubtree(node)) return;

    const key = `${node.frameId}:${node.callId}`;
    const hasChildren = node.children.length > 0;
    const isCollapsed = this.collapsedCalls.has(key);

    const row = document.createElement('div');
    row.className = 'le-trace-row';

    const main = document.createElement('div');
    main.className = 'le-trace-main';
    main.style.paddingLeft = `${depth * 14}px`;

    const toggle = document.createElement('span');
    toggle.className = 'le-trace-toggle';
    toggle.textContent = hasChildren ? (isCollapsed ? '▸' : '▾') : '·';
    if (hasChildren) {
      toggle.onclick = () => {
        if (this.collapsedCalls.has(key)) this.collapsedCalls.delete(key);
        else this.collapsedCalls.add(key);
        this.renderNow();
      };
    }

    const fnSpan = document.createElement('span');
    fnSpan.className = 'le-trace-fn';
    fnSpan.textContent = `[${node.name}]`;

    const detail = document.createElement('span');
    detail.className = 'le-trace-detail';
    const argsStr = `(${node.args.join(', ')})`;
    if (node.error) {
      detail.classList.add('le-trace-err-text');
      detail.textContent = `${argsStr} ✕ ${node.error}`;
    } else if (node.ret !== undefined) {
      detail.textContent = `${argsStr} → ${node.ret}`;
    } else {
      detail.textContent = argsStr;
    }
    detail.title = detail.textContent;

    main.append(toggle, fnSpan, detail);

    if (node.durationMs !== undefined) {
      const dur = document.createElement('span');
      dur.className = 'le-trace-dur';
      dur.textContent = `${node.durationMs}ms`;
      main.appendChild(dur);
    }

    const loc = this.makeLocationTag(node.file, node.line, node.fileId, node.frameId);
    row.append(main, loc);
    out.appendChild(row);

    if (hasChildren && !isCollapsed) {
      for (const child of node.children) {
        this.renderCallNode(child, depth + 1, out);
      }
    }
  }

  private renderWriteRow(ev: TraceEvent): HTMLElement {
    const row = document.createElement('div');
    row.className = 'le-trace-row';

    const main = document.createElement('div');
    main.className = 'le-trace-main';

    const varSpan = document.createElement('span');
    varSpan.className = 'le-trace-var';
    varSpan.textContent = ev.name || 'var';

    const detail = document.createElement('span');
    detail.className = 'le-trace-detail';
    detail.textContent = `${ev.prev ?? 'undefined'} → ${ev.next ?? 'undefined'}`;
    detail.title = detail.textContent;

    main.append(varSpan, detail);
    const loc = this.makeLocationTag(ev.file || 'script.js', ev.line ?? 1, ev.fileId, ev.frameId);
    row.append(main, loc);
    return row;
  }

  private renderTimelineRow(ev: TraceEvent): HTMLElement {
    if (ev.kind === 'write') return this.renderWriteRow(ev);

    const row = document.createElement('div');
    row.className = 'le-trace-row';

    const main = document.createElement('div');
    main.className = 'le-trace-main';
    main.style.paddingLeft = `${Math.min(ev.depth, 10) * 10}px`;

    if (ev.kind === 'console') {
      const lv = ev.level || 'log';
      if (lv === 'warn') row.classList.add('le-trace-console-warn');
      if (lv === 'error') row.classList.add('le-trace-console-error');

      const tag = document.createElement('span');
      tag.className = 'le-badge';
      tag.textContent = `console.${lv}`;

      const detail = document.createElement('span');
      detail.className = 'le-trace-detail';
      detail.textContent = (ev.messages || []).join(' ');
      detail.title = detail.textContent;

      const loc = document.createElement('span');
      loc.className = 'le-trace-loc';
      loc.style.cursor = 'default';
      loc.textContent = ev.frameId;

      main.append(tag, detail);
      row.append(main, loc);
      return row;
    }

    if (ev.kind === 'error') {
      const tag = document.createElement('span');
      tag.className = 'le-badge le-badge-err';
      tag.textContent = 'THROW';

      const detail = document.createElement('span');
      detail.className = 'le-trace-detail le-trace-err-text';
      detail.textContent = ev.error || 'Error';

      main.append(tag, detail);
      row.append(main);
      return row;
    }

    // enter
    const fnSpan = document.createElement('span');
    fnSpan.className = 'le-trace-fn';
    fnSpan.textContent = `[${ev.name || 'fn'}]`;

    const detail = document.createElement('span');
    detail.className = 'le-trace-detail';
    detail.textContent = `(${(ev.args || []).join(', ')})`;

    main.append(fnSpan, detail);
    const loc = this.makeLocationTag(ev.file || 'script.js', ev.line ?? 1, ev.fileId, ev.frameId);
    row.append(main, loc);
    return row;
  }
}
