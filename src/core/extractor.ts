import { FRAME_ID_ATTR, HOST_ID, RUNTIME_CONFIG } from '../config';
import type {
  CrossOriginFrame,
  EditorFile,
  TargetDescriptor,
  TargetState,
  UnfetchedResource,
} from '../types';
import { formatCode, isLikelyMinified } from './formatter';
import { collectObservedResources } from './scanner';

export function escapeAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

export function serializeAttributes(el: Element): string {
  return Array.from(el.attributes)
    .map((a) => ` ${a.name}="${escapeAttr(a.value)}"`)
    .join('');
}

export function resolveUrl(raw: string, base: string): string {
  if (!raw) return '';
  try {
    return new URL(raw, base).href;
  } catch {
    return '';
  }
}

/**
 * Rewrites relative url(...) references inside external CSS to absolute URLs.
 */
export function rewriteCssUrls(css: string, cssBaseUrl: string): string {
  return css.replace(
    /url\(\s*(['"]?)(?!data:|blob:|https?:|\/\/|#)([^'")]+)\1\s*\)/gi,
    (match, quote: string, rel: string) => {
      const resolved = resolveUrl(rel.trim(), cssBaseUrl);
      return resolved ? `url(${quote}${resolved}${quote})` : match;
    },
  );
}

export function isJsScriptTag(el: HTMLScriptElement): boolean {
  const type = (el.getAttribute('type') || '').trim();
  if (!type) return true;
  const mime = type.split(';')[0].trim().toLowerCase();
  return (
    mime === 'text/javascript' ||
    mime === 'application/javascript' ||
    mime === 'application/ecmascript' ||
    mime === 'text/ecmascript' ||
    mime === 'module'
  );
}

export function extractFilename(url: string, fallback: string): string {
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).slice(0, 32);
    return fallback;
  } catch {
    return fallback;
  }
}

function getOriginPrefix(baseHref: string): string {
  try {
    return new URL(baseHref).origin;
  } catch {
    return 'local://document';
  }
}

function makeHtmlVirtualPath(url: string, baseHref: string): string {
  try {
    const u = new URL(url || baseHref);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      const p = u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname;
      return `${u.origin}${p}`;
    }
  } catch {
    // ignore
  }
  return `${getOriginPrefix(baseHref)}/index.html`;
}

interface FetchTextResult {
  ok: boolean;
  text?: string;
  reason?: 'cors' | 'network' | 'size-limit' | 'empty';
  sizeBytes?: number;
}

async function fetchExternalResource(url: string, maxBytes: number): Promise<FetchTextResult> {
  try {
    const resp = await fetch(url, { cache: 'force-cache' });
    if (!resp.ok) {
      return { ok: false, reason: 'network' };
    }
    const contentLen = Number(resp.headers.get('content-length') || '0');
    if (contentLen > maxBytes) {
      return { ok: false, reason: 'size-limit', sizeBytes: contentLen };
    }
    const text = await resp.text();
    if (text.length > maxBytes) {
      return { ok: false, reason: 'size-limit', sizeBytes: text.length };
    }
    if (!text.trim()) {
      return { ok: false, reason: 'empty' };
    }
    return { ok: true, text };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isCors = /cors|failed to fetch|networkerror|typeerror/i.test(msg);
    return { ok: false, reason: isCors ? 'cors' : 'network' };
  }
}

function createEditorFile(params: {
  id: string;
  kind: 'html' | 'css' | 'js';
  name: string;
  virtualPath: string;
  sourceUrl?: string;
  isInline: boolean;
  rawContent: string;
  isModule?: boolean;
  autoFormat: boolean;
}): EditorFile {
  const raw = params.rawContent;
  const minified = isLikelyMinified(raw);
  const shouldFormat = params.autoFormat && minified;
  const formatted = shouldFormat ? formatCode(raw, params.kind) : raw;
  return {
    id: params.id,
    kind: params.kind,
    name: params.name,
    virtualPath: params.virtualPath,
    sourceUrl: params.sourceUrl,
    isInline: params.isInline,
    content: formatted,
    rawContent: raw,
    initialContent: formatted,
    isFormatted: shouldFormat,
    wasMinified: minified,
    enabled: true,
    isModule: params.kind === 'js' ? Boolean(params.isModule) : undefined,
    traceEnabled: params.kind === 'js' ? true : undefined,
    dirty: false,
  };
}

/**
 * Stamps data-le-fid onto <iframe> elements in the extracted document root
 * so parent HTML edits preserve mapping to child TargetStates.
 */
function stampIframeAnchors(
  extractedRoot: Element,
  parentId: string,
  liveDoc: Document,
  childIds: string[],
): void {
  if (childIds.length === 0) return;

  const liveIframes = Array.from(liveDoc.querySelectorAll('iframe')).filter(
    (el) => !el.hasAttribute('data-le-preview'),
  );
  const extractedIframes = Array.from(extractedRoot.querySelectorAll('iframe')).filter(
    (el) => !el.hasAttribute('data-le-preview'),
  );

  // Build lookup of live iframe index -> childId (matching scanner convention)
  const expectedIdByIndex = new Map<number, string>();
  liveIframes.forEach((_el, idx) => {
    const fid = parentId === 'top' ? `f-${idx}` : `${parentId}-${idx}`;
    if (childIds.includes(fid)) {
      expectedIdByIndex.set(idx, fid);
    }
  });

  // First pass: direct index match when counts align or by id/name/src signature
  const usedFids = new Set<string>();
  extractedIframes.forEach((el, idx) => {
    const directFid = expectedIdByIndex.get(idx);
    if (directFid && !usedFids.has(directFid)) {
      const liveEl = liveIframes[idx];
      const sameIdentity =
        liveEl &&
        ((el.id && el.id === liveEl.id) ||
          (el.getAttribute('name') && el.getAttribute('name') === liveEl.getAttribute('name')) ||
          (el.getAttribute('src') || '') === (liveEl.getAttribute('src') || ''));
      if (sameIdentity || extractedIframes.length === liveIframes.length) {
        el.setAttribute(FRAME_ID_ATTR, directFid);
        usedFids.add(directFid);
      }
    }
  });

  // Second pass: match remaining unanchored extracted iframes by id/name/src
  extractedIframes.forEach((el) => {
    if (el.hasAttribute(FRAME_ID_ATTR)) return;
    const elId = el.id;
    const elName = el.getAttribute('name');
    const elSrc = el.getAttribute('src') || '';

    for (const [idx, fid] of expectedIdByIndex.entries()) {
      if (usedFids.has(fid)) continue;
      const liveEl = liveIframes[idx];
      if (!liveEl) continue;
      if (
        (elId && elId === liveEl.id) ||
        (elName && elName === liveEl.getAttribute('name')) ||
        (elSrc && elSrc === (liveEl.getAttribute('src') || ''))
      ) {
        el.setAttribute(FRAME_ID_ATTR, fid);
        usedFids.add(fid);
        break;
      }
    }
  });
}

export function cloneFiles(files: EditorFile[]): EditorFile[] {
  return files.map((f) => ({ ...f }));
}

export async function extractTargetState(
  descriptor: TargetDescriptor,
  crossOriginFrames: CrossOriginFrame[],
  options: { autoFormat: boolean; maxFetchBytes?: number },
): Promise<TargetState> {
  const { win, doc } = descriptor;
  const maxFetchBytes = options.maxFetchBytes ?? RUNTIME_CONFIG.maxFetchBytes;

  let fetchedDoc: Document | null = null;
  let href = '';
  try {
    href = win.location.href;
  } catch {
    href = descriptor.url;
  }

  if (/^https?:\/\//i.test(href)) {
    try {
      const resp = await fetch(href, { cache: 'force-cache' });
      if (resp.ok && (resp.headers.get('content-type') || '').toLowerCase().includes('html')) {
        const htmlText = await resp.text();
        fetchedDoc = new DOMParser().parseFromString(htmlText, 'text/html');
      }
    } catch {
      // Fallback to live DOM clone
    }
  }

  const root = fetchedDoc
    ? fetchedDoc.documentElement
    : (doc.documentElement.cloneNode(true) as HTMLElement);

  // Remove editor host element if cloned from live DOM
  const existingHost = root.querySelector(`#${HOST_ID}`);
  if (existingHost) existingHost.remove();
  // Remove any loader script if present
  root.querySelectorAll('script[data-le-loader]').forEach((s) => s.remove());

  let head = root.querySelector('head');
  if (!head) {
    head = root.ownerDocument.createElement('head');
    root.insertBefore(head, root.firstChild);
  }
  let body = root.querySelector('body');
  if (!body) {
    body = root.ownerDocument.createElement('body');
    root.appendChild(body);
  }

  // Stamp data-le-fid anchors onto child iframes in the extracted DOM
  stampIframeAnchors(root, descriptor.id, doc, descriptor.childIds);

  const rawBaseUri = doc.baseURI || '';
  const baseHref =
    !rawBaseUri || /^about:/i.test(rawBaseUri) ? document.baseURI || location.href : rawBaseUri;
  const originPrefix = getOriginPrefix(baseHref);

  const unfetchedResources: UnfetchedResource[] = [];
  let cssInlineIdx = 0;
  let cssExtIdx = 0;
  let jsInlineIdx = 0;
  let jsExtIdx = 0;
  let seq = 1;

  // Extract CSS (<style> and <link rel="stylesheet">)
  const cssElements = Array.from(root.querySelectorAll('style, link[rel~="stylesheet"]'));
  const cssFilesOrNull = await Promise.all(
    cssElements.map(async (el) => {
      if (el.tagName === 'STYLE') {
        const text = (el.textContent || '').trim();
        el.remove();
        if (!text) return null;
        const name = `inline-${++cssInlineIdx}.css`;
        return createEditorFile({
          id: `f${seq++}`,
          kind: 'css',
          name,
          virtualPath: `${originPrefix}/__inline__/${name}`,
          isInline: true,
          rawContent: text,
          autoFormat: options.autoFormat,
        });
      }

      const rawHref = el.getAttribute('href') || '';
      const resolved = resolveUrl(rawHref, baseHref);
      if (!resolved) return null;

      const res = await fetchExternalResource(resolved, maxFetchBytes);
      if (!res.ok || !res.text) {
        if (res.reason && res.reason !== 'empty') {
          unfetchedResources.push({
            kind: 'css',
            url: resolved,
            reason: res.reason,
            sizeBytes: res.sizeBytes,
          });
        }
        // Keep original <link> tag intact in <head>
        return null;
      }

      el.remove();
      const rewritten = rewriteCssUrls(res.text, resolved).trim();
      const name = extractFilename(resolved, `style-${++cssExtIdx}.css`);
      return createEditorFile({
        id: `f${seq++}`,
        kind: 'css',
        name,
        virtualPath: resolved,
        sourceUrl: resolved,
        isInline: false,
        rawContent: rewritten,
        autoFormat: options.autoFormat,
      });
    }),
  );

  // Extract JS (<script> with JS / module type)
  const scriptElements = Array.from(root.querySelectorAll('script')).filter(isJsScriptTag);
  const jsFilesOrNull = await Promise.all(
    scriptElements.map(async (el) => {
      const isModule = /^module$/i.test((el.getAttribute('type') || '').trim());
      const rawSrc = el.getAttribute('src');
      if (!rawSrc) {
        const text = (el.textContent || '').trim();
        el.remove();
        if (!text) return null;
        const name = `inline-${++jsInlineIdx}.js`;
        return createEditorFile({
          id: `f${seq++}`,
          kind: 'js',
          name,
          virtualPath: `${originPrefix}/__inline__/${name}`,
          isInline: true,
          rawContent: text,
          isModule,
          autoFormat: options.autoFormat,
        });
      }

      const resolved = resolveUrl(rawSrc, baseHref);
      if (!resolved) return null;

      const res = await fetchExternalResource(resolved, maxFetchBytes);
      if (!res.ok || !res.text) {
        if (res.reason && res.reason !== 'empty') {
          unfetchedResources.push({
            kind: 'js',
            url: resolved,
            reason: res.reason,
            sizeBytes: res.sizeBytes,
          });
        }
        // Keep original <script src="..."> tag intact
        return null;
      }

      el.remove();
      const name = extractFilename(resolved, `script-${++jsExtIdx}.js`);
      return createEditorFile({
        id: `f${seq++}`,
        kind: 'js',
        name,
        virtualPath: resolved,
        sourceUrl: resolved,
        isInline: false,
        rawContent: res.text.trim(),
        isModule,
        autoFormat: options.autoFormat,
      });
    }),
  );

  const htmlFile = createEditorFile({
    id: 'f0',
    kind: 'html',
    name: extractFilename(href || baseHref, 'index.html') || 'HTML',
    virtualPath: makeHtmlVirtualPath(href, baseHref),
    sourceUrl: href || undefined,
    isInline: false,
    rawContent: body.innerHTML.trim(),
    autoFormat: options.autoFormat,
  });

  const files: EditorFile[] = [htmlFile];
  for (const f of cssFilesOrNull) {
    if (f) files.push(f);
  }
  for (const f of jsFilesOrNull) {
    if (f) files.push(f);
  }

  const baseTag = head.querySelector('base') ? '' : `<base href="${escapeAttr(baseHref)}">`;

  return {
    id: descriptor.id,
    parentId: descriptor.parentId,
    childIds: [...descriptor.childIds],
    label: descriptor.label,
    url: descriptor.url,
    baseHref,
    htmlAttrs: serializeAttributes(root),
    bodyAttrs: serializeAttributes(body),
    headHtml: head.innerHTML,
    baseTag,
    files,
    activeFileId: htmlFile.id,
    nextFileSeq: seq,
    dirty: false,
    initialSnapshot: {
      files: cloneFiles(files),
      nextFileSeq: seq,
    },
    unfetchedResources,
    crossOriginFrames: [...crossOriginFrames],
    observedResources: collectObservedResources(win),
  };
}
