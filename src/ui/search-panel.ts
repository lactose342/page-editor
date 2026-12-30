import { searchAcrossTargets, type SearchMatch, type SearchOptions } from '../core/search-engine';
import type { FrameId, TargetState } from '../types';

export interface SearchPanelCallbacks {
  getSearchTargets: (allFrames: boolean) => TargetState[];
  onJumpToMatch: (match: SearchMatch) => void;
  onReplaceAll: (
    query: string,
    replacement: string,
    options: SearchOptions,
    allFrames: boolean,
  ) => Promise<number>;
}

export class SearchPanelView {
  public readonly element: HTMLElement;
  private readonly callbacks: SearchPanelCallbacks;

  private readonly queryInput: HTMLInputElement;
  private readonly replaceInput: HTMLInputElement;
  private readonly replaceRow: HTMLElement;
  private readonly btnCase: HTMLButtonElement;
  private readonly btnRegex: HTMLButtonElement;
  private readonly chkAllFrames: HTMLInputElement;
  private readonly statusText: HTMLElement;
  private readonly listEl: HTMLElement;

  private caseSensitive = false;
  private useRegex = false;
  private showReplace = false;
  private searchTimer: number | null = null;

  constructor(callbacks: SearchPanelCallbacks) {
    this.callbacks = callbacks;

    this.element = document.createElement('div');
    this.element.className = 'le-search-panel';

    const controls = document.createElement('div');
    controls.className = 'le-search-controls';

    const row1 = document.createElement('div');
    row1.className = 'le-search-row';

    const btnToggleReplace = document.createElement('button');
    btnToggleReplace.type = 'button';
    btnToggleReplace.className = 'le-btn le-btn-icon';
    btnToggleReplace.textContent = '▸';
    btnToggleReplace.title = 'Toggle Replace';
    btnToggleReplace.onclick = () => {
      this.showReplace = !this.showReplace;
      btnToggleReplace.textContent = this.showReplace ? '▾' : '▸';
      this.replaceRow.style.display = this.showReplace ? 'flex' : 'none';
    };

    this.queryInput = document.createElement('input');
    this.queryInput.type = 'search';
    this.queryInput.className = 'le-trace-filter';
    this.queryInput.placeholder = 'Search across HTML / CSS / JS...';
    this.queryInput.oninput = () => this.scheduleSearch();
    this.queryInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.runSearchNow();
      }
    };

    this.btnCase = document.createElement('button');
    this.btnCase.type = 'button';
    this.btnCase.className = 'le-btn le-btn-icon';
    this.btnCase.textContent = 'Aa';
    this.btnCase.title = 'Match Case';
    this.btnCase.onclick = () => {
      this.caseSensitive = !this.caseSensitive;
      this.btnCase.classList.toggle('le-btn-active', this.caseSensitive);
      this.runSearchNow();
    };

    this.btnRegex = document.createElement('button');
    this.btnRegex.type = 'button';
    this.btnRegex.className = 'le-btn le-btn-icon';
    this.btnRegex.textContent = '.*';
    this.btnRegex.title = 'Use Regular Expression';
    this.btnRegex.onclick = () => {
      this.useRegex = !this.useRegex;
      this.btnRegex.classList.toggle('le-btn-active', this.useRegex);
      this.runSearchNow();
    };

    const lblAll = document.createElement('label');
    lblAll.className = 'le-check';
    lblAll.title = 'Search across all loaded iframe targets';
    this.chkAllFrames = document.createElement('input');
    this.chkAllFrames.type = 'checkbox';
    this.chkAllFrames.onchange = () => this.runSearchNow();
    lblAll.append(this.chkAllFrames, document.createTextNode('All Frames'));

    row1.append(btnToggleReplace, this.queryInput, this.btnCase, this.btnRegex, lblAll);

    // Replace row
    this.replaceRow = document.createElement('div');
    this.replaceRow.className = 'le-search-row';
    this.replaceRow.style.display = 'none';

    this.replaceInput = document.createElement('input');
    this.replaceInput.type = 'text';
    this.replaceInput.className = 'le-trace-filter';
    this.replaceInput.placeholder = 'Replace with...';

    const btnReplaceAll = document.createElement('button');
    btnReplaceAll.type = 'button';
    btnReplaceAll.className = 'le-btn le-btn-primary';
    btnReplaceAll.textContent = 'Replace All';
    btnReplaceAll.onclick = async () => {
      const q = this.queryInput.value;
      if (!q) return;
      const replaced = await this.callbacks.onReplaceAll(
        q,
        this.replaceInput.value,
        { caseSensitive: this.caseSensitive, regex: this.useRegex },
        this.chkAllFrames.checked,
      );
      if (replaced > 0) {
        this.runSearchNow();
      }
    };

    this.replaceRow.append(this.replaceInput, btnReplaceAll);
    controls.append(row1, this.replaceRow);

    const statusBar = document.createElement('div');
    statusBar.className = 'le-trace-status';
    this.statusText = document.createElement('span');
    this.statusText.textContent = 'Enter a keyword to search across all extracted files.';
    statusBar.appendChild(this.statusText);

    this.listEl = document.createElement('div');
    this.listEl.className = 'le-trace-list';

    this.element.append(controls, statusBar, this.listEl);
  }

  public setVisible(visible: boolean): void {
    this.element.classList.toggle('is-visible', visible);
    if (visible) {
      this.queryInput.focus();
      this.queryInput.select();
      if (this.queryInput.value) {
        this.runSearchNow();
      }
    }
  }

  public refreshIfVisible(): void {
    if (this.element.classList.contains('is-visible') && this.queryInput.value) {
      this.runSearchNow();
    }
  }

  private scheduleSearch(): void {
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      this.runSearchNow();
    }, 140);
  }

  public runSearchNow(): void {
    const query = this.queryInput.value;
    this.listEl.innerHTML = '';

    if (!query) {
      this.statusText.textContent = 'Enter a keyword to search across all extracted files.';
      return;
    }

    const targets = this.callbacks.getSearchTargets(this.chkAllFrames.checked);
    const res = searchAcrossTargets(targets, query, {
      caseSensitive: this.caseSensitive,
      regex: this.useRegex,
      maxMatches: 500,
    });

    if (res.error) {
      this.statusText.textContent = `Regex error: ${res.error}`;
      return;
    }

    this.statusText.textContent =
      `${res.matches.length}${res.truncated ? '+' : ''} match${res.matches.length === 1 ? '' : 'es'} in ${res.fileCount} file${res.fileCount === 1 ? '' : 's'}` +
      (res.truncated ? ' (showing first 500)' : '');

    if (res.matches.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '16px 12px';
      empty.style.color = '#64748b';
      empty.textContent = 'No matches found.';
      this.listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    const showFramePrefix = this.chkAllFrames.checked && targets.length > 1;

    for (const match of res.matches) {
      frag.appendChild(this.renderMatchRow(match, showFramePrefix));
    }
    this.listEl.appendChild(frag);
  }

  private renderMatchRow(match: SearchMatch, showFramePrefix: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = 'le-trace-row le-search-hit';
    row.onclick = () => this.callbacks.onJumpToMatch(match);

    const main = document.createElement('div');
    main.className = 'le-trace-main';

    // Trim long lines around the match so snippets are readable on mobile
    const raw = match.lineText;
    const startWindow = Math.max(0, match.col - 32);
    const endWindow = Math.min(raw.length, match.col + Math.max(match.length, 1) + 64);
    const prefixEllipsis = startWindow > 0 ? '…' : '';
    const suffixEllipsis = endWindow < raw.length ? '…' : '';

    const before = prefixEllipsis + raw.slice(startWindow, match.col);
    const hit = raw.slice(match.col, match.col + match.length);
    const after = raw.slice(match.col + match.length, endWindow) + suffixEllipsis;

    const snippet = document.createElement('span');
    snippet.className = 'le-search-snippet';
    snippet.append(document.createTextNode(before));
    const mark = document.createElement('mark');
    mark.className = 'le-search-mark';
    mark.textContent = hit;
    snippet.append(mark, document.createTextNode(after));
    main.appendChild(snippet);

    const loc = document.createElement('span');
    loc.className = 'le-trace-loc';
    const frameTag: FrameId = match.frameId;
    loc.textContent = showFramePrefix
      ? `${frameTag}:${match.fileName} [${match.line}]`
      : `${match.fileName} [${match.line}]`;
    loc.title = `${match.fileName} line ${match.line}`;

    row.append(main, loc);
    return row;
  }
}
