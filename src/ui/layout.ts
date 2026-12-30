import { MESSAGE_CHANNEL, RUNTIME_CONFIG, STYLE_ID_ATTR } from '../config';
import { compileTarget, type CompileOptions } from '../core/compiler';
import { extractTargetState } from '../core/extractor';
import { scanPageTargets, type ScanResult } from '../core/scanner';
import { replaceAllInText, type SearchMatch, type SearchOptions } from '../core/search-engine';
import { EditorStore } from '../core/store';
import { buildDirectoryTree } from '../core/tree-builder';
import { CodeEditor } from '../editor/cm-editor';
import type {
  EditorFile,
  FrameId,
  HostElement,
  RuntimeErrorEntry,
  TargetState,
  TraceEvent,
  ViewMode,
} from '../types';
import { showConfirmModal } from './modal';
import { SearchPanelView } from './search-panel';
import { SidebarTreeView } from './sidebar-tree';
import { EDITOR_STYLES } from './styles';

export interface TraceIntegration {
  panelElement: HTMLElement;
  buildRuntimeScript: (frameId: FrameId) => string;
  instrumentScript: NonNullable<CompileOptions['instrumentScript']>;
  ingestEvents: (events: TraceEvent[], throttledCount: number, capped?: boolean) => void;
  clearEvents: () => void;
  setActiveTraceEnabled: (enabled: boolean) => void;
  setVisible: (visible: boolean) => void;
  onJumpToLocation?: (cb: (fileName: string, line: number, fileId?: string, frameId?: FrameId) => void) => void;
}

const MOBILE_ACCESSORY_KEYS: Array<{ label: string; insert?: string; back?: number; action?: 'undo' | 'redo' | 'tab' }> = [
  { label: 'Tab', action: 'tab' },
  { label: '{ }', insert: '{}', back: 1 },
  { label: '( )', insert: '()', back: 1 },
  { label: '[ ]', insert: '[]', back: 1 },
  { label: '=>', insert: ' => ' },
  { label: ';', insert: ';' },
  { label: ':', insert: ':' },
  { label: '=', insert: '=' },
  { label: '"', insert: '""', back: 1 },
  { label: "'", insert: "''", back: 1 },
  { label: '< >', insert: '<>', back: 1 },
  { label: '/', insert: '/' },
  { label: 'Undo', action: 'undo' },
  { label: 'Redo', action: 'redo' },
];

export class LiveEditorApp {
  private readonly host: HostElement;
  private readonly shadow: ShadowRoot;
  private readonly cleanupHost: () => void;
  private readonly store = new EditorStore();
  private readonly scanResult: ScanResult;
  private readonly traceIntegration?: TraceIntegration;

  private readonly shell: HTMLElement;
  private readonly previewFrame: HTMLIFrameElement;
  private readonly editorPane: HTMLElement;
  private readonly resizer: HTMLElement;
  private readonly targetSelect: HTMLSelectElement;
  private readonly tabsEl: HTMLElement;
  private readonly noticeBar: HTMLElement;
  private readonly noticeText: HTMLElement;
  private readonly errorPanel: HTMLElement;
  private readonly errorList: HTMLElement;
  private readonly cmHost: HTMLElement;
  private readonly accessoryBar: HTMLElement;
  private readonly codeEditor: CodeEditor;
  private readonly sidebar: SidebarTreeView;
  private readonly searchPanel: SearchPanelView;

  private readonly chkEnabled: HTMLInputElement;
  private readonly lblEnabled: HTMLLabelElement;
  private readonly chkModule: HTMLInputElement;
  private readonly lblModule: HTMLLabelElement;
  private readonly chkTraceFile: HTMLInputElement;
  private readonly lblTraceFile: HTMLLabelElement;
  private readonly chkAutoFmt: HTMLInputElement;
  private readonly btnView: HTMLButtonElement;
  private readonly btnSearchMode: HTMLButtonElement;
  private readonly btnTraceMode: HTMLButtonElement;
  private readonly btnKeysBar: HTMLButtonElement;
  private readonly resetMenuPop: HTMLElement;

  private viewMode: ViewMode = 'split';
  private panelHidden = false;
  private activePanel: 'code' | 'search' | 'trace' = 'code';
  private traceWrites = true;
  private showAccessoryBar = false;
  private debounceTimer: number | null = null;
  private runtimeErrors: RuntimeErrorEntry[] = [];
  private destroyed = false;

  private readonly onWindowMessage: (e: MessageEvent) => void;
  private readonly onGlobalClick: (e: Event) => void;

  constructor(
    host: HostElement,
    shadow: ShadowRoot,
    cleanupHost: () => void,
    traceIntegration?: TraceIntegration,
  ) {
    this.host = host;
    this.shadow = shadow;
    this.cleanupHost = cleanupHost;
    this.traceIntegration = traceIntegration;

    this.scanResult = scanPageTargets(window);
    this.store.registerDescriptors(this.scanResult.targets);

    const styleEl = document.createElement('style');
    styleEl.textContent = EDITOR_STYLES;
    this.shadow.appendChild(styleEl);

    this.shell = document.createElement('div');
    this.shell.className = 'le-shell';
    this.shadow.appendChild(this.shell);

    // Preview Pane
    const previewPane = document.createElement('div');
    previewPane.className = 'le-preview-pane';
    this.previewFrame = document.createElement('iframe');
    this.previewFrame.className = 'le-preview-frame';
    this.previewFrame.setAttribute('data-le-preview', '1');
    previewPane.appendChild(this.previewFrame);

    // Resizer
    this.resizer = document.createElement('div');
    this.resizer.className = 'le-resizer';
    this.resizer.title = 'Drag to resize split';

    // Editor Pane
    this.editorPane = document.createElement('div');
    this.editorPane.className = 'le-editor-pane';

    // Header
    const header = document.createElement('div');
    header.className = 'le-header';

    const btnTree = document.createElement('button');
    btnTree.type = 'button';
    btnTree.className = 'le-btn le-btn-icon';
    btnTree.textContent = '☰';
    btnTree.title = 'Toggle Directory Tree';
    btnTree.onclick = () => {
      this.sidebar.toggle();
      this.renderTree();
    };

    this.targetSelect = document.createElement('select');
    this.targetSelect.className = 'le-target-select';
    this.targetSelect.title = 'Select Target Document / iframe';
    this.populateTargetSelect();
    this.targetSelect.onchange = () => {
      void this.switchTarget(this.targetSelect.value);
    };

    const btnRun = document.createElement('button');
    btnRun.type = 'button';
    btnRun.className = 'le-btn le-btn-primary';
    btnRun.textContent = 'Run';
    btnRun.title = 'Recompile Preview (Ctrl+Enter)';
    btnRun.onclick = () => this.compileAndRenderPreview();

    this.btnSearchMode = document.createElement('button');
    this.btnSearchMode.type = 'button';
    this.btnSearchMode.className = 'le-btn';
    this.btnSearchMode.textContent = 'Search';
    this.btnSearchMode.title = 'Search & Replace across all files (Ctrl+Shift+F)';
    this.btnSearchMode.onclick = () => this.toggleWorkspacePanel('search');

    this.btnTraceMode = document.createElement('button');
    this.btnTraceMode.type = 'button';
    this.btnTraceMode.className = 'le-btn';
    this.btnTraceMode.textContent = 'Trace';
    this.btnTraceMode.title = 'Toggle JS Execution Trace Panel';
    if (!this.traceIntegration) {
      this.btnTraceMode.style.display = 'none';
    }
    this.btnTraceMode.onclick = () => this.toggleWorkspacePanel('trace');

    this.btnView = document.createElement('button');
    this.btnView.type = 'button';
    this.btnView.className = 'le-btn';
    this.btnView.textContent = 'View';
    this.btnView.title = 'Cycle Split / Editor / Preview';
    this.btnView.onclick = () => this.cycleViewMode();

    // Reset dropdown menu
    const menuWrap = document.createElement('div');
    menuWrap.className = 'le-menu-wrap';
    const btnResetMenu = document.createElement('button');
    btnResetMenu.type = 'button';
    btnResetMenu.className = 'le-btn';
    btnResetMenu.textContent = 'Reset ▾';
    btnResetMenu.title = 'Reset file, target, or exit editor';

    this.resetMenuPop = document.createElement('div');
    this.resetMenuPop.className = 'le-menu-pop';

    const miResetFile = this.makeMenuItem('Reset Current File', false, () => void this.confirmResetFile());
    const miResetTarget = this.makeMenuItem('Reset Current Target', false, () => void this.confirmResetTarget());
    const miExit = this.makeMenuItem('Exit & Restore Original Page', true, () => void this.confirmFullExit());
    this.resetMenuPop.append(miResetFile, miResetTarget, miExit);

    btnResetMenu.onclick = (e) => {
      e.stopPropagation();
      this.resetMenuPop.classList.toggle('is-open');
    };
    menuWrap.append(btnResetMenu, this.resetMenuPop);

    const btnHide = document.createElement('button');
    btnHide.type = 'button';
    btnHide.className = 'le-btn le-btn-icon';
    btnHide.textContent = '×';
    btnHide.title = 'Hide editor panel (keeps modified preview)';
    btnHide.onclick = () => this.toggleHidden();

    header.append(
      btnTree,
      this.targetSelect,
      btnRun,
      this.btnSearchMode,
      this.btnTraceMode,
      this.btnView,
      menuWrap,
      btnHide,
    );

    // Body (Sidebar + Main Column)
    const body = document.createElement('div');
    body.className = 'le-body';

    this.sidebar = new SidebarTreeView({
      onSelectFile: (fileId) => this.openFile(fileId),
      onSelectFrame: (frameId) => void this.switchTarget(frameId),
      onAddFile: (kind) => this.addNewFile(kind),
      onCloseMobileDrawer: () => {
        if (this.isMobileViewport()) {
          this.sidebar.setOpen(false);
        }
      },
    });
    this.sidebar.element.addEventListener('le-tree-redraw', () => this.renderTree());
    // Default open sidebar on wide desktop, closed on mobile
    this.sidebar.setOpen(window.innerWidth > 960);

    const mainCol = document.createElement('div');
    mainCol.className = 'le-main-col';

    // Tabs
    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'le-tabs';

    // Options Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'le-toolbar';

    this.lblEnabled = document.createElement('label');
    this.lblEnabled.className = 'le-check';
    this.chkEnabled = document.createElement('input');
    this.chkEnabled.type = 'checkbox';
    this.lblEnabled.append(this.chkEnabled, document.createTextNode('ON'));
    this.chkEnabled.onchange = () => this.onToggleFileEnabled();

    this.lblModule = document.createElement('label');
    this.lblModule.className = 'le-check';
    this.chkModule = document.createElement('input');
    this.chkModule.type = 'checkbox';
    this.lblModule.append(this.chkModule, document.createTextNode('module'));
    this.chkModule.onchange = () => this.onToggleFileModule();

    this.lblTraceFile = document.createElement('label');
    this.lblTraceFile.className = 'le-check';
    this.chkTraceFile = document.createElement('input');
    this.chkTraceFile.type = 'checkbox';
    this.lblTraceFile.append(this.chkTraceFile, document.createTextNode('trace'));
    this.chkTraceFile.onchange = () => this.onToggleFileTrace();

    const lblAutoFmt = document.createElement('label');
    lblAutoFmt.className = 'le-check';
    lblAutoFmt.title = 'Auto-format minified files on load';
    this.chkAutoFmt = document.createElement('input');
    this.chkAutoFmt.type = 'checkbox';
    this.chkAutoFmt.checked = this.store.autoFormat;
    lblAutoFmt.append(this.chkAutoFmt, document.createTextNode('AutoFmt'));
    this.chkAutoFmt.onchange = () => {
      this.store.autoFormat = this.chkAutoFmt.checked;
    };

    const btnFormat = document.createElement('button');
    btnFormat.type = 'button';
    btnFormat.className = 'le-btn';
    btnFormat.textContent = 'Format';
    btnFormat.onclick = () => this.formatCurrentFile();

    const btnSearch = document.createElement('button');
    btnSearch.type = 'button';
    btnSearch.className = 'le-btn';
    btnSearch.textContent = 'Find';
    btnSearch.onclick = () => this.codeEditor.openSearch();

    const btnWrap = document.createElement('button');
    btnWrap.type = 'button';
    btnWrap.className = 'le-btn';
    btnWrap.textContent = 'Wrap';
    btnWrap.onclick = () => {
      const wrapped = this.codeEditor.toggleLineWrapping();
      btnWrap.classList.toggle('le-btn-active', wrapped);
    };

    this.btnKeysBar = document.createElement('button');
    this.btnKeysBar.type = 'button';
    this.btnKeysBar.className = 'le-btn';
    this.btnKeysBar.textContent = 'Keys';
    this.btnKeysBar.title = 'Toggle mobile code symbol bar';
    this.btnKeysBar.onclick = () => this.toggleAccessoryBar();

    const btnAddCss = document.createElement('button');
    btnAddCss.type = 'button';
    btnAddCss.className = 'le-btn';
    btnAddCss.textContent = '+CSS';
    btnAddCss.onclick = () => this.addNewFile('css');

    const btnAddJs = document.createElement('button');
    btnAddJs.type = 'button';
    btnAddJs.className = 'le-btn';
    btnAddJs.textContent = '+JS';
    btnAddJs.onclick = () => this.addNewFile('js');

    const tbSpacer = document.createElement('span');
    tbSpacer.className = 'le-spacer';

    toolbar.append(
      this.lblEnabled,
      this.lblModule,
      this.lblTraceFile,
      lblAutoFmt,
      btnFormat,
      btnSearch,
      btnWrap,
      this.btnKeysBar,
      tbSpacer,
      btnAddCss,
      btnAddJs,
    );

    // Notice Bar (unfetched resources / cross-origin iframes)
    this.noticeBar = document.createElement('div');
    this.noticeBar.className = 'le-notice-bar';
    this.noticeText = document.createElement('span');
    const btnNoticeDetails = document.createElement('button');
    btnNoticeDetails.type = 'button';
    btnNoticeDetails.className = 'le-btn';
    btnNoticeDetails.style.height = '24px';
    btnNoticeDetails.textContent = 'Details';
    btnNoticeDetails.onclick = () => this.showNoticeDetails();
    this.noticeBar.append(this.noticeText, btnNoticeDetails);

    // Workspace View (CodeMirror + Optional Trace Panel)
    const workspaceView = document.createElement('div');
    workspaceView.className = 'le-workspace-view';

    this.cmHost = document.createElement('div');
    this.cmHost.className = 'le-cm-host';
    this.codeEditor = new CodeEditor({
      parent: this.cmHost,
      shadowRoot: this.shadow,
      onChange: (value) => this.onCodeChanged(value),
      onRunShortcut: () => this.compileAndRenderPreview(),
      onGlobalSearchShortcut: () => this.setWorkspacePanel('search'),
    });

    this.searchPanel = new SearchPanelView({
      getSearchTargets: (allFrames) => this.getSearchTargets(allFrames),
      onJumpToMatch: (match) => void this.jumpToSearchMatch(match),
      onReplaceAll: (query, replacement, opts, allFrames) =>
        this.replaceAcrossFiles(query, replacement, opts, allFrames),
    });

    workspaceView.append(this.cmHost, this.searchPanel.element);
    if (this.traceIntegration) {
      workspaceView.appendChild(this.traceIntegration.panelElement);
      this.traceIntegration.onJumpToLocation?.((fileName, line, fileId, frameId) => {
        void this.jumpToSourceLocation(fileName, line, fileId, frameId);
      });
    }

    // Mobile Accessory Key Bar
    this.accessoryBar = document.createElement('div');
    this.accessoryBar.className = 'le-accessory-bar';
    for (const item of MOBILE_ACCESSORY_KEYS) {
      const k = document.createElement('button');
      k.type = 'button';
      k.className = 'le-acc-key';
      k.textContent = item.label;
      k.onpointerdown = (e) => {
        // Keep focus on CodeMirror on mobile tap
        e.preventDefault();
      };
      k.onclick = () => {
        if (item.action === 'undo') this.codeEditor.undo();
        else if (item.action === 'redo') this.codeEditor.redo();
        else if (item.action === 'tab') this.codeEditor.insertText('  ');
        else if (item.insert) this.codeEditor.insertText(item.insert, item.back ?? 0);
      };
      this.accessoryBar.appendChild(k);
    }

    // Auto-enable symbol accessory bar on mobile screens
    this.showAccessoryBar = this.isMobileViewport();
    this.syncAccessoryBarVisibility();

    // Error Panel
    this.errorPanel = document.createElement('div');
    this.errorPanel.className = 'le-error-panel';
    const errHead = document.createElement('div');
    errHead.className = 'le-error-head';
    const errTitle = document.createElement('span');
    errTitle.textContent = 'Runtime Errors & Warnings';
    const errClear = document.createElement('button');
    errClear.type = 'button';
    errClear.className = 'le-btn le-btn-subtle';
    errClear.style.height = '22px';
    errClear.textContent = 'Clear';
    errClear.onclick = () => this.clearErrors();
    errHead.append(errTitle, errClear);
    this.errorList = document.createElement('div');
    this.errorList.className = 'le-error-list';
    this.errorPanel.append(errHead, this.errorList);

    mainCol.append(
      this.tabsEl,
      toolbar,
      this.noticeBar,
      workspaceView,
      this.accessoryBar,
      this.errorPanel,
    );

    body.append(this.sidebar.backdrop, this.sidebar.element, mainCol);
    this.editorPane.append(header, body);

    // Floating restore pill for preview-fullscreen mode
    const floatPill = document.createElement('div');
    floatPill.className = 'le-float-pill';
    const btnRestore = document.createElement('button');
    btnRestore.type = 'button';
    btnRestore.className = 'le-btn le-btn-primary';
    btnRestore.textContent = 'Editor';
    btnRestore.onclick = () => this.setViewMode('split');
    const btnFloatHide = document.createElement('button');
    btnFloatHide.type = 'button';
    btnFloatHide.className = 'le-btn le-btn-icon';
    btnFloatHide.textContent = '×';
    btnFloatHide.title = 'Hide floating button (re-run bookmarklet to restore)';
    btnFloatHide.onclick = () => this.toggleHidden();
    floatPill.append(btnRestore, btnFloatHide);

    this.shell.append(previewPane, this.resizer, this.editorPane, floatPill);

    // Wire host toggle & destroy callbacks
    this.host._t = () => this.toggleHidden();
    this.host._destroy = () => this.destroy();

    // Resizer drag (Mouse + Touch / Pointer)
    this.bindResizer();

    // Global message listener (errors + trace batches from preview iframe & nested child iframes)
    this.onWindowMessage = (e: MessageEvent) => {
      if (this.destroyed) return;
      const data = e.data;
      if (!data || typeof data !== 'object' || data.ch !== MESSAGE_CHANNEL) return;
      // Only accept messages coming from inside our preview iframe tree
      if (!this.isFromPreviewWindow(e.source)) return;

      if (data.type === 'error') {
        this.pushError(String(data.frameId || this.store.activeTargetId), String(data.message || 'Error'));
      } else if (data.type === 'trace-batch' && this.traceIntegration) {
        const events = Array.isArray(data.events) ? (data.events as TraceEvent[]) : [];
        const throttled = Number(data.throttled || 0);
        const capped = Boolean(data.capped);
        this.traceIntegration.ingestEvents(events, throttled, capped);
      }
    };
    window.addEventListener('message', this.onWindowMessage);

    this.onGlobalClick = () => {
      this.resetMenuPop.classList.remove('is-open');
    };
    this.shadow.addEventListener('click', this.onGlobalClick);

    // Load initial target ("top")
    void this.switchTarget('top');
  }

  private isMobileViewport(): boolean {
    return window.innerWidth <= RUNTIME_CONFIG.mobileBreakpointPx;
  }

  private isFromPreviewWindow(source: MessageEventSource | null): boolean {
    if (!source) return false;
    const previewWin = this.previewFrame.contentWindow;
    if (!previewWin) return false;
    if (source === previewWin) return true;
    try {
      let cur = source as Window;
      let guard = 0;
      while (cur && guard++ < 12) {
        if (cur === previewWin) return true;
        if (!cur.parent || cur.parent === cur) break;
        cur = cur.parent;
      }
    } catch {
      // Cross-origin frame inside preview cannot match
    }
    return false;
  }

  private makeMenuItem(label: string, danger: boolean, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = danger ? 'le-menu-item is-danger' : 'le-menu-item';
    btn.textContent = label;
    btn.onclick = (e) => {
      e.stopPropagation();
      this.resetMenuPop.classList.remove('is-open');
      onClick();
    };
    return btn;
  }

  private populateTargetSelect(): void {
    this.targetSelect.innerHTML = '';
    for (const desc of this.scanResult.targets) {
      const opt = document.createElement('option');
      opt.value = desc.id;
      const dirty = this.store.hasDirtySubtree(desc.id);
      opt.textContent = `${dirty ? '● ' : ''}${desc.label}`;
      this.targetSelect.appendChild(opt);
    }
    this.targetSelect.value = this.store.activeTargetId;
  }

  private refreshTargetLabels(): void {
    for (const opt of Array.from(this.targetSelect.options)) {
      const desc = this.store.descriptors.get(opt.value);
      if (!desc) continue;
      const dirty = this.store.hasDirtySubtree(desc.id);
      opt.textContent = `${dirty ? '● ' : ''}${desc.label}`;
    }
  }

  public async switchTarget(frameId: FrameId): Promise<void> {
    const descriptor = this.store.descriptors.get(frameId);
    if (!descriptor) return;

    this.store.activeTargetId = frameId;
    this.targetSelect.value = frameId;

    if (!this.store.getTargetState(frameId)) {
      const cross = this.scanResult.crossOriginByParent.get(frameId) || [];
      const extracted = await extractTargetState(descriptor, cross, {
        autoFormat: this.store.autoFormat,
      });
      this.store.setTargetState(extracted);
    }

    const state = this.store.getTargetState(frameId);
    if (!state) return;

    this.openFile(state.activeFileId);
    this.renderNoticeBar();
    this.compileAndRenderPreview();
  }

  private openFile(fileId: string): void {
    const file = this.store.setActiveFile(fileId);
    if (!file) return;

    if (this.activePanel !== 'code') {
      this.setWorkspacePanel('code');
    }

    this.codeEditor.setDocument(file.content, file.kind);
    this.syncToolbarForFile(file);
    this.renderTabs();
    this.renderTree();
  }

  private syncToolbarForFile(file: EditorFile): void {
    this.lblEnabled.style.display = file.kind === 'html' ? 'none' : 'inline-flex';
    this.chkEnabled.checked = file.enabled;

    this.lblModule.style.display = file.kind === 'js' ? 'inline-flex' : 'none';
    this.chkModule.checked = Boolean(file.isModule);

    this.lblTraceFile.style.display =
      this.traceIntegration && file.kind === 'js' ? 'inline-flex' : 'none';
    this.chkTraceFile.checked = file.traceEnabled !== false;
  }

  private renderTabs(): void {
    const state = this.store.getTargetState();
    if (!state) return;
    this.tabsEl.innerHTML = '';

    for (const file of state.files) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'le-tab';
      if (file.id === state.activeFileId) btn.classList.add('is-active');
      if (!file.enabled) btn.classList.add('is-disabled');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = file.name;
      btn.appendChild(nameSpan);

      if (file.dirty) {
        const dot = document.createElement('span');
        dot.className = 'le-dot-dirty';
        btn.appendChild(dot);
      }

      btn.onclick = () => this.openFile(file.id);
      this.tabsEl.appendChild(btn);
    }
  }

  private renderTree(): void {
    const state = this.store.getTargetState();
    if (!state) return;
    const tree = buildDirectoryTree(
      state,
      this.store.descriptors,
      this.store.targets,
      (id) => this.store.hasDirtySubtree(id),
    );
    this.sidebar.render(tree, state.activeFileId, state.id);
  }

  private renderNoticeBar(): void {
    const state = this.store.getTargetState();
    if (!state) return;
    const unfetchedCount = state.unfetchedResources.length;
    const crossCount = state.crossOriginFrames.length;
    if (unfetchedCount === 0 && crossCount === 0) {
      this.noticeBar.classList.remove('is-visible');
      return;
    }
    const parts: string[] = [];
    if (unfetchedCount > 0) parts.push(`Unfetched resources: ${unfetchedCount} (original tags kept)`);
    if (crossCount > 0) parts.push(`Cross-origin iframes: ${crossCount}`);
    this.noticeText.textContent = parts.join(' | ');
    this.noticeBar.classList.add('is-visible');
  }

  private showNoticeDetails(): void {
    const state = this.store.getTargetState();
    if (!state) return;
    const lines: string[] = [];
    if (state.unfetchedResources.length > 0) {
      lines.push('[Unfetched External Resources]');
      for (const r of state.unfetchedResources) {
        lines.push(`- (${r.kind.toUpperCase()} / ${r.reason}) ${r.url}`);
      }
    }
    if (state.crossOriginFrames.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('[Cross-Origin / Sandboxed iframes]');
      for (const cf of state.crossOriginFrames) {
        lines.push(`- ${cf.label}: ${cf.src}`);
      }
    }
    void showConfirmModal(this.shell, {
      title: 'Unfetched & Restricted Resources',
      message: lines.join('\n') || 'None',
      confirmLabel: 'OK',
    });
  }

  private onCodeChanged(value: string): void {
    const file = this.store.getActiveFile();
    if (!file) return;
    this.store.updateFileContent(file.id, value);
    this.renderTabs();
    this.renderTree();
    this.refreshTargetLabels();

    if (file.kind === 'css' && this.applyCssInPlace(file)) {
      return;
    }

    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    const delay =
      file.kind === 'html' ? RUNTIME_CONFIG.debounceHtmlMs : RUNTIME_CONFIG.debounceJsMs;
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      this.compileAndRenderPreview();
    }, delay);
  }

  private applyCssInPlace(file: EditorFile): boolean {
    try {
      const doc = this.previewFrame.contentDocument;
      if (!doc) return false;
      const styleEl = doc.querySelector(`style[${STYLE_ID_ATTR}="${file.id}"]`);
      if (!styleEl) return false;
      styleEl.textContent = file.enabled ? file.content : '';
      return true;
    } catch {
      return false;
    }
  }

  private onToggleFileEnabled(): void {
    const file = this.store.getActiveFile();
    if (!file) return;
    this.store.toggleFileEnabled(file.id, this.chkEnabled.checked);
    this.renderTabs();
    this.renderTree();
    this.refreshTargetLabels();

    if (file.kind === 'css' && this.applyCssInPlace(file)) {
      return;
    }
    this.compileAndRenderPreview();
  }

  private onToggleFileModule(): void {
    const file = this.store.getActiveFile();
    if (!file) return;
    this.store.toggleFileModule(file.id, this.chkModule.checked);
    this.refreshTargetLabels();
    this.compileAndRenderPreview();
  }

  private onToggleFileTrace(): void {
    const file = this.store.getActiveFile();
    if (!file) return;
    this.store.toggleFileTrace(file.id, this.chkTraceFile.checked);
    if (this.store.traceEnabled) {
      this.compileAndRenderPreview();
    }
  }

  private addNewFile(kind: 'css' | 'js'): void {
    const added = this.store.addNewFile(kind);
    if (!added) return;
    this.openFile(added.id);
    this.refreshTargetLabels();
    this.compileAndRenderPreview();
    this.codeEditor.focus();
  }

  private formatCurrentFile(): void {
    const file = this.store.formatActiveFile();
    if (!file) return;
    this.codeEditor.replaceContent(file.content);
    this.renderTabs();
    this.renderTree();
    this.refreshTargetLabels();
    if (file.kind === 'css' && this.applyCssInPlace(file)) return;
    this.compileAndRenderPreview();
  }

  public compileAndRenderPreview(): void {
    this.clearErrors();
    const compiled = compileTarget(this.store.activeTargetId, this.store, {
      traceEnabled: this.store.traceEnabled,
      traceWrites: this.traceWrites,
      buildTraceRuntime: this.traceIntegration?.buildRuntimeScript,
      instrumentScript: this.traceIntegration?.instrumentScript,
    });

    for (const w of compiled.warnings) {
      this.pushError(this.store.activeTargetId, `[Warn] ${w}`);
    }

    this.previewFrame.srcdoc = compiled.html;
  }

  private toggleWorkspacePanel(panel: 'search' | 'trace'): void {
    if (panel === 'trace' && !this.traceIntegration) return;
    this.setWorkspacePanel(this.activePanel === panel ? 'code' : panel);
  }

  private setWorkspacePanel(panel: 'code' | 'search' | 'trace'): void {
    this.activePanel = panel;
    this.cmHost.classList.toggle('is-hidden', panel !== 'code');
    this.searchPanel.setVisible(panel === 'search');
    this.traceIntegration?.setVisible(panel === 'trace');
    this.btnSearchMode.classList.toggle('le-btn-active', panel === 'search');
    this.btnTraceMode.classList.toggle('le-btn-active', panel === 'trace');
    this.syncAccessoryBarVisibility();
  }

  public setTraceCaptureEnabled(enabled: boolean): void {
    if (this.store.traceEnabled === enabled) return;
    this.store.traceEnabled = enabled;
    if (enabled) {
      this.traceIntegration?.clearEvents();
    }
    this.traceIntegration?.setActiveTraceEnabled(enabled);
    this.btnTraceMode.textContent = enabled ? 'Trace ●' : 'Trace';
    this.compileAndRenderPreview();
  }

  public setTraceWritesEnabled(traceWrites: boolean): void {
    if (this.traceWrites === traceWrites) return;
    this.traceWrites = traceWrites;
    if (this.store.traceEnabled) {
      this.traceIntegration?.clearEvents();
      this.compileAndRenderPreview();
    }
  }

  private toggleAccessoryBar(): void {
    this.showAccessoryBar = !this.showAccessoryBar;
    this.syncAccessoryBarVisibility();
  }

  private syncAccessoryBarVisibility(): void {
    const visible = this.showAccessoryBar && this.activePanel === 'code';
    this.accessoryBar.classList.toggle('is-visible', visible);
    this.btnKeysBar.classList.toggle('le-btn-active', this.showAccessoryBar);
  }

  private getSearchTargets(allFrames: boolean): TargetState[] {
    if (allFrames) {
      return Array.from(this.store.targets.values());
    }
    const cur = this.store.getTargetState();
    return cur ? [cur] : [];
  }

  private async jumpToSearchMatch(match: SearchMatch): Promise<void> {
    if (match.frameId !== this.store.activeTargetId && this.store.descriptors.has(match.frameId)) {
      await this.switchTarget(match.frameId);
    }
    this.openFile(match.fileId);
    this.codeEditor.goToMatch(match.line, match.col, match.length);
  }

  private async replaceAcrossFiles(
    query: string,
    replacement: string,
    options: SearchOptions,
    allFrames: boolean,
  ): Promise<number> {
    const targets = this.getSearchTargets(allFrames);
    let totalCount = 0;
    let affectedFiles = 0;
    const plan: Array<{ targetId: FrameId; fileId: string; nextContent: string }> = [];

    for (const target of targets) {
      for (const file of target.files) {
        const res = replaceAllInText(file.content, query, replacement, options);
        if (res.error) {
          this.pushError(target.id, `Replace error: ${res.error}`);
          return 0;
        }
        if (res.count > 0) {
          totalCount += res.count;
          affectedFiles++;
          plan.push({ targetId: target.id, fileId: file.id, nextContent: res.nextContent });
        }
      }
    }

    if (totalCount === 0) return 0;

    const confirm = await showConfirmModal(this.shell, {
      title: 'Replace Across Files',
      message: `Replace ${totalCount} occurrence${totalCount === 1 ? '' : 's'} across ${affectedFiles} file${affectedFiles === 1 ? '' : 's'}?`,
      confirmLabel: 'Replace All',
    });
    if (confirm !== 'confirm') return 0;

    for (const item of plan) {
      this.store.updateFileContent(item.fileId, item.nextContent, item.targetId);
    }

    const active = this.store.getActiveFile();
    if (active) {
      this.codeEditor.replaceContent(active.content);
    }
    this.renderTabs();
    this.renderTree();
    this.refreshTargetLabels();
    this.compileAndRenderPreview();
    return totalCount;
  }

  private async jumpToSourceLocation(
    fileName: string,
    line: number,
    fileId?: string,
    frameId?: FrameId,
  ): Promise<void> {
    if (frameId && frameId !== this.store.activeTargetId && this.store.descriptors.has(frameId)) {
      await this.switchTarget(frameId);
    }
    const state = this.store.getTargetState();
    if (!state) return;
    const match =
      (fileId ? state.files.find((f) => f.id === fileId) : undefined) ||
      state.files.find((f) => f.name === fileName);
    if (!match) return;
    this.openFile(match.id);
    this.codeEditor.goToLine(line);
  }

  private cycleViewMode(): void {
    const next: ViewMode =
      this.viewMode === 'split' ? 'editor' : this.viewMode === 'editor' ? 'preview' : 'split';
    this.setViewMode(next);
  }

  private setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.panelHidden = false;
    this.syncShellClasses();
  }

  private toggleHidden(): void {
    this.panelHidden = !this.panelHidden;
    if (!this.panelHidden && this.viewMode === 'preview') {
      this.viewMode = 'split';
    }
    this.syncShellClasses();
  }

  private syncShellClasses(): void {
    this.shell.classList.remove('mode-editor', 'mode-preview', 'mode-hidden');
    if (this.panelHidden) {
      this.shell.classList.add('mode-hidden');
    } else if (this.viewMode === 'editor') {
      this.shell.classList.add('mode-editor');
    } else if (this.viewMode === 'preview') {
      this.shell.classList.add('mode-preview');
    }
    this.btnView.textContent =
      this.viewMode === 'split' ? 'Split' : this.viewMode === 'editor' ? 'Full' : 'Prev';
  }

  private bindResizer(): void {
    let dragging = false;

    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const rect = this.shell.getBoundingClientRect();
      if (this.isMobileViewport()) {
        const yFromBottom = rect.bottom - e.clientY;
        const pct = Math.max(20, Math.min(85, (yFromBottom / Math.max(1, rect.height)) * 100));
        this.editorPane.style.height = `${pct.toFixed(1)}%`;
      } else {
        const xFromRight = rect.right - e.clientX;
        const pct = Math.max(22, Math.min(82, (xFromRight / Math.max(1, rect.width)) * 100));
        this.editorPane.style.width = `${pct.toFixed(1)}%`;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      this.shell.classList.remove('is-resizing');
      try {
        this.resizer.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    this.resizer.addEventListener('pointerdown', (e: PointerEvent) => {
      dragging = true;
      this.shell.classList.add('is-resizing');
      try {
        this.resizer.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      e.preventDefault();
    });

    this.resizer.addEventListener('pointermove', onMove);
    this.resizer.addEventListener('pointerup', onUp);
    this.resizer.addEventListener('pointercancel', onUp);
  }

  private async confirmResetFile(): Promise<void> {
    const file = this.store.getActiveFile();
    if (!file) return;
    const secondary = file.wasMinified ? 'Restore Raw Minified' : undefined;
    const result = await showConfirmModal(this.shell, {
      title: `Reset File: ${file.name}`,
      message: 'Discard unsaved edits in this file and restore its initial state?',
      confirmLabel: 'Reset File',
      secondaryLabel: secondary,
      danger: true,
    });
    if (result === 'cancel') return;
    const updated = this.store.resetCurrentFile(this.store.activeTargetId, result === 'secondary');
    if (!updated) return;
    this.codeEditor.replaceContent(updated.content);
    this.syncToolbarForFile(updated);
    this.renderTabs();
    this.renderTree();
    this.refreshTargetLabels();
    if (updated.kind === 'css' && this.applyCssInPlace(updated)) return;
    this.compileAndRenderPreview();
  }

  private async confirmResetTarget(): Promise<void> {
    const state = this.store.getTargetState();
    if (!state) return;
    const result = await showConfirmModal(this.shell, {
      title: `Reset Target: ${state.label}`,
      message:
        'Restore ALL files, ON/OFF states, and module flags in this target back to their initial snapshot? Added files in this target will be removed.',
      confirmLabel: 'Reset Target',
      danger: true,
    });
    if (result !== 'confirm') return;
    this.store.resetCurrentTarget(state.id);
    const active = this.store.getActiveFile(state.id);
    if (active) {
      this.openFile(active.id);
    }
    this.refreshTargetLabels();
    this.compileAndRenderPreview();
  }

  private async confirmFullExit(): Promise<void> {
    const result = await showConfirmModal(this.shell, {
      title: 'Exit Live Editor',
      message:
        'Destroy the live editor overlay and return to the untouched original page? All unsaved edits will be discarded.',
      confirmLabel: 'Exit & Restore Page',
      danger: true,
    });
    if (result !== 'confirm') return;
    this.destroy();
  }

  private pushError(frameId: FrameId, message: string): void {
    this.runtimeErrors.push({ ts: Date.now(), frameId, message });
    if (this.runtimeErrors.length > 80) {
      this.runtimeErrors.shift();
    }
    this.errorList.textContent = this.runtimeErrors
      .map((item) => `[${item.frameId}] ${item.message}`)
      .join('\n');
    this.errorPanel.classList.add('is-visible');
  }

  private clearErrors(): void {
    this.runtimeErrors = [];
    this.errorList.textContent = '';
    this.errorPanel.classList.remove('is-visible');
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    window.removeEventListener('message', this.onWindowMessage);
    this.shadow.removeEventListener('click', this.onGlobalClick);
    this.codeEditor.destroy();
    this.cleanupHost();
  }
}
