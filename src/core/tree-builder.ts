import type { FrameId, TargetDescriptor, TargetState, TreeNode } from '../types';

function splitOriginAndSegments(urlStr: string): { origin: string; segments: string[] } {
  try {
    const u = new URL(urlStr);
    const origin = u.origin && u.origin !== 'null' ? u.origin : `${u.protocol}//document`;
    const segments = u.pathname
      .split('/')
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    if (segments.length === 0) {
      segments.push('index.html');
    }
    return { origin, segments };
  } catch {
    return { origin: 'local://document', segments: [urlStr || 'index.html'] };
  }
}

function getOrCreateFolder(parent: TreeNode, name: string, fullPath: string, type: 'origin' | 'folder'): TreeNode {
  let child = parent.children.find((c) => c.type === type && c.name === name);
  if (!child) {
    child = {
      id: `${type}:${fullPath}`,
      name,
      fullPath,
      type,
      children: [],
      editable: false,
    };
    parent.children.push(child);
  }
  return child;
}

function sortTree(node: TreeNode): void {
  const rank = (n: TreeNode): number => {
    if (n.type === 'origin') return 0;
    if (n.type === 'frame') return 1;
    if (n.type === 'folder') return 2;
    if (n.type === 'file') return 3;
    return 4;
  };
  node.children.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
  for (const child of node.children) {
    sortTree(child);
  }
}

/**
 * Builds a unified directory tree rooted by origin/path for the currently selected target,
 * including editable files, child iframes, unfetched resources, and PerformanceResourceTiming entries.
 */
export function buildDirectoryTree(
  state: TargetState,
  allDescriptors: Map<FrameId, TargetDescriptor>,
  allTargets: Map<FrameId, TargetState>,
  hasDirtySubtree: (id: FrameId) => boolean,
): TreeNode[] {
  const virtualRoot: TreeNode = {
    id: 'root',
    name: '/',
    fullPath: '/',
    type: 'folder',
    children: [],
    editable: false,
  };

  const knownUrls = new Set<string>();

  // 1. Editable files in current target
  for (const file of state.files) {
    if (file.sourceUrl) knownUrls.add(file.sourceUrl);
    const { origin, segments } = splitOriginAndSegments(file.virtualPath);
    const originNode = getOrCreateFolder(virtualRoot, origin, origin, 'origin');
    let cursor = originNode;
    let runningPath = origin;

    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      runningPath += `/${seg}`;
      cursor = getOrCreateFolder(cursor, seg, runningPath, 'folder');
    }

    const leafName = segments[segments.length - 1] || file.name;
    runningPath += `/${leafName}`;
    cursor.children.push({
      id: `file:${state.id}:${file.id}`,
      name: leafName,
      fullPath: runningPath,
      type: 'file',
      children: [],
      fileId: file.id,
      fileKind: file.kind,
      frameId: state.id,
      editable: true,
      dirty: file.dirty,
      disabled: !file.enabled,
    });
  }

  // 2. Unfetched resources (CORS / network / size-limit)
  for (const res of state.unfetchedResources) {
    knownUrls.add(res.url);
    const { origin, segments } = splitOriginAndSegments(res.url);
    const originNode = getOrCreateFolder(virtualRoot, origin, origin, 'origin');
    let cursor = originNode;
    let runningPath = origin;

    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      runningPath += `/${seg}`;
      cursor = getOrCreateFolder(cursor, seg, runningPath, 'folder');
    }

    const leafName = segments[segments.length - 1] || res.url;
    runningPath += `/${leafName}`;
    const reasonLabel =
      res.reason === 'size-limit'
        ? `>${Math.round((res.sizeBytes || 0) / 1024)}KB`
        : res.reason.toUpperCase();
    cursor.children.push({
      id: `unfetched:${res.url}`,
      name: leafName,
      fullPath: runningPath,
      type: 'resource',
      children: [],
      fileKind: res.kind,
      editable: false,
      readonlyReason: reasonLabel,
    });
  }

  // 3. Observed Performance API resources (read-only)
  for (const obs of state.observedResources) {
    if (knownUrls.has(obs.url)) continue;
    if (!/^https?:\/\//i.test(obs.url)) continue;
    knownUrls.add(obs.url);

    const { origin, segments } = splitOriginAndSegments(obs.url);
    const originNode = getOrCreateFolder(virtualRoot, origin, origin, 'origin');
    let cursor = originNode;
    let runningPath = origin;

    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i];
      runningPath += `/${seg}`;
      cursor = getOrCreateFolder(cursor, seg, runningPath, 'folder');
    }

    const leafName = segments[segments.length - 1] || obs.url;
    runningPath += `/${leafName}`;
    cursor.children.push({
      id: `obs:${obs.url}`,
      name: leafName,
      fullPath: runningPath,
      type: 'resource',
      children: [],
      editable: false,
      readonlyReason: obs.initiatorType || 'RO',
    });
  }

  // 4. Child iframes (same-origin & cross-origin)
  if (state.childIds.length > 0 || state.crossOriginFrames.length > 0) {
    const framesFolder = getOrCreateFolder(virtualRoot, '__iframes__', '/__iframes__', 'folder');
    for (const cid of state.childIds) {
      const desc = allDescriptors.get(cid);
      const childState = allTargets.get(cid);
      const label = desc?.label || childState?.label || cid;
      framesFolder.children.push({
        id: `frame:${cid}`,
        name: label,
        fullPath: `/__iframes__/${cid}`,
        type: 'frame',
        children: [],
        frameId: cid,
        editable: true,
        dirty: hasDirtySubtree(cid),
      });
    }
    for (const cf of state.crossOriginFrames) {
      framesFolder.children.push({
        id: `xframe:${cf.id}`,
        name: `${cf.label} (${cf.src})`,
        fullPath: `/__iframes__/${cf.id}`,
        type: 'frame',
        children: [],
        editable: false,
        readonlyReason: 'CROSS-ORIGIN',
      });
    }
  }

  sortTree(virtualRoot);
  return virtualRoot.children;
}
