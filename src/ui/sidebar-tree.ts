import type { FrameId, TreeNode } from '../types';

export interface SidebarTreeCallbacks {
  onSelectFile: (fileId: string) => void;
  onSelectFrame: (frameId: FrameId) => void;
  onAddFile: (kind: 'css' | 'js') => void;
  onCloseMobileDrawer: () => void;
}

export class SidebarTreeView {
  public readonly element: HTMLElement;
  public readonly backdrop: HTMLElement;
  private readonly listContainer: HTMLElement;
  private readonly filterInput: HTMLInputElement;
  private readonly collapsedIds = new Set<string>();
  private readonly callbacks: SidebarTreeCallbacks;
  private filterQuery = '';
  private isOpen = false;

  constructor(callbacks: SidebarTreeCallbacks) {
    this.callbacks = callbacks;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'le-sidebar-backdrop';
    this.backdrop.onclick = () => this.setOpen(false);

    this.element = document.createElement('aside');
    this.element.className = 'le-sidebar is-collapsed';

    const head = document.createElement('div');
    head.className = 'le-sidebar-head';
    const title = document.createElement('span');
    title.textContent = 'Explorer';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'le-btn le-btn-subtle le-btn-icon';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close Explorer';
    closeBtn.onclick = () => this.setOpen(false);
    head.append(title, closeBtn);

    const filterWrap = document.createElement('div');
    filterWrap.className = 'le-tree-filter-wrap';
    this.filterInput = document.createElement('input');
    this.filterInput.type = 'search';
    this.filterInput.className = 'le-tree-filter';
    this.filterInput.placeholder = 'Filter files...';
    this.filterInput.oninput = () => {
      this.filterQuery = this.filterInput.value.trim().toLowerCase();
      this.element.dispatchEvent(new CustomEvent('le-tree-redraw'));
    };
    filterWrap.appendChild(this.filterInput);

    this.listContainer = document.createElement('div');
    this.listContainer.className = 'le-tree-scroll';

    const footer = document.createElement('div');
    footer.className = 'le-sidebar-footer';
    const row = document.createElement('div');
    row.className = 'le-sidebar-footer-row';
    const addCssBtn = document.createElement('button');
    addCssBtn.type = 'button';
    addCssBtn.className = 'le-btn';
    addCssBtn.textContent = '+ CSS';
    addCssBtn.onclick = () => {
      this.callbacks.onAddFile('css');
      this.callbacks.onCloseMobileDrawer();
    };
    const addJsBtn = document.createElement('button');
    addJsBtn.type = 'button';
    addJsBtn.className = 'le-btn';
    addJsBtn.textContent = '+ JS';
    addJsBtn.onclick = () => {
      this.callbacks.onAddFile('js');
      this.callbacks.onCloseMobileDrawer();
    };
    row.append(addCssBtn, addJsBtn);
    footer.append(row);

    this.element.append(head, filterWrap, this.listContainer, footer);
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.element.classList.toggle('is-collapsed', !open);
    this.backdrop.classList.toggle('is-visible', open);
  }

  public toggle(): boolean {
    this.setOpen(!this.isOpen);
    return this.isOpen;
  }

  public getOpen(): boolean {
    return this.isOpen;
  }

  public render(nodes: TreeNode[], activeFileId: string, activeFrameId: FrameId): void {
    this.listContainer.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const node of nodes) {
      this.renderNode(node, 0, activeFileId, activeFrameId, frag);
    }
    this.listContainer.appendChild(frag);
  }

  private nodeMatchesFilter(node: TreeNode): boolean {
    if (!this.filterQuery) return true;
    if (
      node.name.toLowerCase().includes(this.filterQuery) ||
      node.fullPath.toLowerCase().includes(this.filterQuery)
    ) {
      return true;
    }
    return node.children.some((c) => this.nodeMatchesFilter(c));
  }

  private renderNode(
    node: TreeNode,
    depth: number,
    activeFileId: string,
    activeFrameId: FrameId,
    out: DocumentFragment,
  ): void {
    if (!this.nodeMatchesFilter(node)) return;

    const isContainer = node.type === 'origin' || node.type === 'folder';
    const isCollapsed = !this.filterQuery && this.collapsedIds.has(node.id);

    const row = document.createElement('div');
    row.className = 'le-tree-row';
    row.style.paddingLeft = `${6 + depth * 12}px`;
    row.title = node.fullPath;

    if (!node.editable && !isContainer) {
      row.classList.add('is-readonly');
    }
    if (node.disabled) {
      row.classList.add('is-disabled');
    }
    if (node.type === 'file' && node.fileId === activeFileId && node.frameId === activeFrameId) {
      row.classList.add('is-active');
    }

    const caret = document.createElement('span');
    caret.className = 'le-tree-caret';
    if (isContainer) {
      caret.textContent = isCollapsed ? '▸' : '▾';
    } else if (node.type === 'frame') {
      caret.textContent = '◫';
    } else if (node.fileKind === 'html') {
      caret.textContent = '◇';
    } else if (node.fileKind === 'css') {
      caret.textContent = '#';
    } else if (node.fileKind === 'js') {
      caret.textContent = 'ƒ';
    } else {
      caret.textContent = '·';
    }

    const name = document.createElement('span');
    name.className = 'le-tree-name';
    name.textContent = node.name;

    const badges = document.createElement('span');
    badges.className = 'le-tree-badges';

    if (node.dirty) {
      const dot = document.createElement('span');
      dot.className = 'le-dot-dirty';
      dot.title = 'Modified';
      badges.appendChild(dot);
    }
    if (node.disabled) {
      const off = document.createElement('span');
      off.className = 'le-badge';
      off.textContent = 'off';
      badges.appendChild(off);
    }
    if (node.readonlyReason) {
      const ro = document.createElement('span');
      const isErr = /CORS|CROSS|NETWORK|SIZE|>/i.test(node.readonlyReason);
      ro.className = `le-badge ${isErr ? 'le-badge-warn' : ''}`;
      ro.textContent = node.readonlyReason;
      badges.appendChild(ro);
    }

    row.append(caret, name, badges);

    if (isContainer) {
      row.onclick = () => {
        if (this.collapsedIds.has(node.id)) {
          this.collapsedIds.delete(node.id);
        } else {
          this.collapsedIds.add(node.id);
        }
        // Re-render trigger via custom event on container
        this.element.dispatchEvent(new CustomEvent('le-tree-redraw'));
      };
    } else if (node.editable && node.type === 'file' && node.fileId) {
      const fileId = node.fileId;
      row.onclick = () => {
        this.callbacks.onSelectFile(fileId);
        this.callbacks.onCloseMobileDrawer();
      };
    } else if (node.editable && node.type === 'frame' && node.frameId) {
      const frameId = node.frameId;
      row.onclick = () => {
        this.callbacks.onSelectFrame(frameId);
        this.callbacks.onCloseMobileDrawer();
      };
    }

    out.appendChild(row);

    if (isContainer && !isCollapsed) {
      for (const child of node.children) {
        this.renderNode(child, depth + 1, activeFileId, activeFrameId, out);
      }
    }
  }
}
