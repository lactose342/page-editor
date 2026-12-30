import type { EditorFile, FileKind, FrameId, TargetDescriptor, TargetState } from '../types';
import { cloneFiles } from './extractor';
import { formatCode } from './formatter';

export class EditorStore {
  public readonly descriptors = new Map<FrameId, TargetDescriptor>();
  public readonly targets = new Map<FrameId, TargetState>();
  public activeTargetId: FrameId = 'top';
  public autoFormat = true;
  public traceEnabled = false;

  public registerDescriptors(descriptors: TargetDescriptor[]): void {
    this.descriptors.clear();
    for (const d of descriptors) {
      this.descriptors.set(d.id, d);
    }
  }

  public setTargetState(state: TargetState): void {
    this.targets.set(state.id, state);
  }

  public getTargetState(id: FrameId = this.activeTargetId): TargetState | undefined {
    return this.targets.get(id);
  }

  public getActiveFile(targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    return state.files.find((f) => f.id === state.activeFileId) || state.files[0];
  }

  public setActiveFile(fileId: string, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = state.files.find((f) => f.id === fileId);
    if (file) {
      state.activeFileId = file.id;
    }
    return file;
  }

  public recomputeTargetDirty(state: TargetState): boolean {
    const initial = state.initialSnapshot.files;
    if (state.files.length !== initial.length) {
      state.dirty = true;
      return true;
    }
    let anyDirty = false;
    for (let i = 0; i < state.files.length; i++) {
      const cur = state.files[i];
      const orig = initial[i];
      const fileDirty =
        !orig ||
        cur.id !== orig.id ||
        cur.content !== orig.initialContent ||
        cur.enabled !== orig.enabled ||
        cur.isModule !== orig.isModule;
      cur.dirty = fileDirty;
      if (fileDirty) anyDirty = true;
    }
    state.dirty = anyDirty;
    return anyDirty;
  }

  /**
   * Returns true if targetId itself OR any loaded descendant iframe is dirty.
   */
  public hasDirtySubtree(frameId: FrameId, visited = new Set<FrameId>()): boolean {
    if (visited.has(frameId)) return false;
    visited.add(frameId);

    const state = this.targets.get(frameId);
    if (state?.dirty) return true;

    const childIds = state?.childIds ?? this.descriptors.get(frameId)?.childIds ?? [];
    for (const cid of childIds) {
      if (this.hasDirtySubtree(cid, visited)) return true;
    }
    return false;
  }

  public updateFileContent(fileId: string, content: string, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = state.files.find((f) => f.id === fileId);
    if (!file) return undefined;
    file.content = content;
    this.recomputeTargetDirty(state);
    return file;
  }

  public toggleFileEnabled(fileId: string, enabled: boolean, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = state.files.find((f) => f.id === fileId);
    if (!file || file.kind === 'html') return undefined;
    file.enabled = enabled;
    this.recomputeTargetDirty(state);
    return file;
  }

  public toggleFileModule(fileId: string, isModule: boolean, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = state.files.find((f) => f.id === fileId);
    if (!file || file.kind !== 'js') return undefined;
    file.isModule = isModule;
    this.recomputeTargetDirty(state);
    return file;
  }

  public toggleFileTrace(fileId: string, traceEnabled: boolean, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = state.files.find((f) => f.id === fileId);
    if (!file || file.kind !== 'js') return undefined;
    file.traceEnabled = traceEnabled;
    return file;
  }

  public addNewFile(kind: Exclude<FileKind, 'html'>, targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const seq = state.nextFileSeq++;
    const id = `f${seq}`;
    const ext = kind === 'css' ? 'css' : 'js';
    const existingCount = state.files.filter((f) => f.isAdded && f.kind === kind).length + 1;
    const name = `new-${existingCount}.${ext}`;

    let origin = 'local://document';
    try {
      origin = new URL(state.baseHref).origin;
    } catch {
      // ignore
    }

    const file: EditorFile = {
      id,
      kind,
      name,
      virtualPath: `${origin}/__added__/${name}`,
      isInline: true,
      isAdded: true,
      content: '',
      rawContent: '',
      initialContent: '',
      isFormatted: false,
      wasMinified: false,
      enabled: true,
      isModule: kind === 'js' ? false : undefined,
      traceEnabled: kind === 'js' ? true : undefined,
      dirty: true,
    };

    state.files.push(file);
    state.activeFileId = file.id;
    this.recomputeTargetDirty(state);
    return file;
  }

  public formatActiveFile(targetId: FrameId = this.activeTargetId): EditorFile | undefined {
    const file = this.getActiveFile(targetId);
    const state = this.targets.get(targetId);
    if (!file || !state) return undefined;
    const formatted = formatCode(file.content, file.kind);
    file.content = formatted;
    file.isFormatted = true;
    this.recomputeTargetDirty(state);
    return file;
  }

  /**
   * Tier 1 Reset: Restore the active file back to its initial captured state (or raw pre-format).
   */
  public resetCurrentFile(
    targetId: FrameId = this.activeTargetId,
    useRawOriginal = false,
  ): EditorFile | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    const file = this.getActiveFile(targetId);
    if (!file) return undefined;

    const orig = state.initialSnapshot.files.find((f) => f.id === file.id);
    if (orig) {
      file.content = useRawOriginal ? orig.rawContent : orig.initialContent;
      file.enabled = orig.enabled;
      file.isModule = orig.isModule;
      file.isFormatted = !useRawOriginal && orig.isFormatted;
    } else {
      // Newly added file: clear content
      file.content = '';
    }
    this.recomputeTargetDirty(state);
    return file;
  }

  /**
   * Tier 2 Reset: Restore the entire selected target back to initialSnapshot.
   */
  public resetCurrentTarget(targetId: FrameId = this.activeTargetId): TargetState | undefined {
    const state = this.targets.get(targetId);
    if (!state) return undefined;
    state.files = cloneFiles(state.initialSnapshot.files);
    state.nextFileSeq = state.initialSnapshot.nextFileSeq;
    state.activeFileId = state.files[0]?.id ?? 'f0';
    state.dirty = false;
    return state;
  }
}
