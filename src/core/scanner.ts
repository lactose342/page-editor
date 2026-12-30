import type { CrossOriginFrame, FrameId, ObservedResource, TargetDescriptor } from '../types';

export interface ScanResult {
  targets: TargetDescriptor[];
  crossOriginByParent: Map<FrameId, CrossOriginFrame[]>;
  frameElementMap: Map<FrameId, HTMLIFrameElement>;
}

/**
 * Recursively scans the top window and all accessible same-origin iframes.
 * Assigns stable hierarchical FrameIds: "top", "f-0", "f-0-1", etc.
 */
export function scanPageTargets(rootWin: Window = window): ScanResult {
  const targets: TargetDescriptor[] = [];
  const crossOriginByParent = new Map<FrameId, CrossOriginFrame[]>();
  const frameElementMap = new Map<FrameId, HTMLIFrameElement>();
  const visitedWindows = new Set<Window>();

  function getSafeHref(win: Window, doc: Document): string {
    try {
      const href = win.location.href;
      if (href && href !== 'about:blank') return href;
    } catch {
      // ignore
    }
    try {
      return doc.URL || doc.baseURI || 'about:blank';
    } catch {
      return 'about:blank';
    }
  }

  function formatTopLabel(href: string): string {
    try {
      const u = new URL(href);
      const path = u.pathname === '/' ? '' : u.pathname;
      const short = (u.hostname + path).slice(0, 28);
      return `Top (${short || 'document'})`;
    } catch {
      return 'Top';
    }
  }

  function walk(
    win: Window,
    id: FrameId,
    parentId: FrameId | null,
    label: string,
    depth: number,
  ): TargetDescriptor | null {
    if (visitedWindows.has(win)) return null;
    let doc: Document | null = null;
    try {
      doc = win.document;
      if (!doc || !doc.documentElement) return null;
    } catch {
      return null;
    }
    visitedWindows.add(win);

    const url = getSafeHref(win, doc);
    const descriptor: TargetDescriptor = {
      id,
      parentId,
      childIds: [],
      label,
      url,
      win,
      doc,
      depth,
    };
    targets.push(descriptor);

    const crossFrames: CrossOriginFrame[] = [];
    const iframes = Array.from(doc.querySelectorAll('iframe'));

    iframes.forEach((iframeEl, index) => {
      // Skip our own preview iframe if somehow present
      if (iframeEl.hasAttribute('data-le-preview')) return;

      const childId = parentId === null ? `f-${index}` : `${id}-${index}`;
      const rawSrc = iframeEl.getAttribute('src') || '';
      const frameTag = iframeEl.id
        ? `#${iframeEl.id}`
        : iframeEl.name
          ? `[name=${iframeEl.name}]`
          : `iframe[${index + 1}]`;
      const childLabel = `${label} > ${frameTag}`;

      let childWin: Window | null = null;
      let canAccess = false;
      try {
        childWin = iframeEl.contentWindow;
        const childDoc = iframeEl.contentDocument;
        if (childWin && childDoc && childDoc.documentElement) {
          canAccess = true;
        }
      } catch {
        canAccess = false;
      }

      if (canAccess && childWin) {
        frameElementMap.set(childId, iframeEl);
        const childDesc = walk(childWin, childId, id, childLabel, depth + 1);
        if (childDesc) {
          descriptor.childIds.push(childId);
        }
      } else {
        crossFrames.push({
          id: childId,
          src: rawSrc || '(cross-origin / sandboxed)',
          label: childLabel,
        });
      }
    });

    crossOriginByParent.set(id, crossFrames);
    return descriptor;
  }

  let topUrl = '';
  try {
    topUrl = rootWin.location.href;
  } catch {
    topUrl = '';
  }
  walk(rootWin, 'top', null, formatTopLabel(topUrl), 0);

  return { targets, crossOriginByParent, frameElementMap };
}

/**
 * Collects observed network resources from Performance API for a given window.
 */
export function collectObservedResources(win: Window): ObservedResource[] {
  try {
    const perf = win.performance;
    if (!perf || typeof perf.getEntriesByType !== 'function') return [];
    const entries = perf.getEntriesByType('resource') as PerformanceResourceTiming[];
    const seen = new Set<string>();
    const results: ObservedResource[] = [];
    for (const entry of entries) {
      if (!entry.name || seen.has(entry.name)) continue;
      seen.add(entry.name);
      results.push({
        url: entry.name,
        initiatorType: entry.initiatorType || 'other',
        transferSize: entry.transferSize || 0,
      });
    }
    return results;
  } catch {
    return [];
  }
}
