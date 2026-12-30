export type FileKind = 'html' | 'css' | 'js';
export type FrameId = string;
export type ViewMode = 'split' | 'editor' | 'preview';

export interface EditorFile {
  id: string;
  kind: FileKind;
  name: string;
  virtualPath: string;
  sourceUrl?: string;
  isInline: boolean;
  isAdded?: boolean;
  content: string;
  rawContent: string;
  initialContent: string;
  isFormatted: boolean;
  wasMinified: boolean;
  enabled: boolean;
  isModule?: boolean;
  traceEnabled?: boolean;
  dirty: boolean;
}

export interface UnfetchedResource {
  kind: 'css' | 'js';
  url: string;
  reason: 'cors' | 'network' | 'size-limit' | 'empty';
  sizeBytes?: number;
}

export interface CrossOriginFrame {
  id: string;
  src: string;
  label: string;
}

export interface ObservedResource {
  url: string;
  initiatorType: string;
  transferSize: number;
}

export interface TargetDescriptor {
  id: FrameId;
  parentId: FrameId | null;
  childIds: FrameId[];
  label: string;
  url: string;
  win: Window;
  doc: Document;
  depth: number;
}

export interface TargetSnapshot {
  files: EditorFile[];
  nextFileSeq: number;
}

export interface TargetState {
  id: FrameId;
  parentId: FrameId | null;
  childIds: FrameId[];
  label: string;
  url: string;
  baseHref: string;
  htmlAttrs: string;
  bodyAttrs: string;
  headHtml: string;
  baseTag: string;
  files: EditorFile[];
  activeFileId: string;
  nextFileSeq: number;
  dirty: boolean;
  initialSnapshot: TargetSnapshot;
  unfetchedResources: UnfetchedResource[];
  crossOriginFrames: CrossOriginFrame[];
  observedResources: ObservedResource[];
}

export interface TreeNode {
  id: string;
  name: string;
  fullPath: string;
  type: 'origin' | 'folder' | 'file' | 'frame' | 'resource';
  children: TreeNode[];
  fileId?: string;
  fileKind?: FileKind;
  frameId?: FrameId;
  editable: boolean;
  dirty?: boolean;
  disabled?: boolean;
  readonlyReason?: string;
}

export type TraceEventKind = 'enter' | 'exit' | 'error' | 'write' | 'console';

export interface TraceEvent {
  seq: number;
  ts: number;
  frameId: FrameId;
  kind: TraceEventKind;
  callId?: number;
  parentCallId?: number;
  depth: number;
  name?: string;
  file?: string;
  fileId?: string;
  line?: number;
  args?: string[];
  ret?: string;
  prev?: string;
  next?: string;
  durationMs?: number;
  error?: string;
  level?: 'log' | 'warn' | 'error' | 'info';
  messages?: string[];
}

export interface TraceCallNode {
  callId: number;
  parentCallId: number;
  frameId: FrameId;
  name: string;
  file: string;
  fileId?: string;
  line: number;
  depth: number;
  args: string[];
  ret?: string;
  error?: string;
  durationMs?: number;
  ts: number;
  children: TraceCallNode[];
}

export interface RuntimeErrorEntry {
  ts: number;
  frameId: FrameId;
  message: string;
}

export interface HostElement extends HTMLElement {
  _t?: () => void;
  _destroy?: () => void;
}
