import { FRAME_ID_ATTR, STYLE_ID_ATTR } from '../config';
import type { EditorFile, FrameId } from '../types';
import { buildCompatHookScript } from './compat-hooks';
import type { EditorStore } from './store';

export interface InstrumentResult {
  code: string;
  warning?: string;
}

export type ScriptInstrumenter = (
  code: string,
  meta: {
    fileName: string;
    fileId: string;
    isModule: boolean;
    frameId: FrameId;
    traceWrites?: boolean;
  },
) => InstrumentResult;

export interface CompileOptions {
  traceEnabled: boolean;
  traceWrites?: boolean;
  buildTraceRuntime?: (frameId: FrameId) => string;
  instrumentScript?: ScriptInstrumenter;
}

export interface CompileOutput {
  html: string;
  warnings: string[];
}

function escapeEndTag(content: string, tagName: 'style' | 'script'): string {
  const re = new RegExp(`</(${tagName})`, 'gi');
  return content.replace(re, '<\\/$1');
}

/**
 * Compiles a target frame into a full `srcdoc` HTML string.
 * Recursively embeds dirty child (or grandchild) iframe states as `srcdoc`
 * while stripping their `src` attributes, preserving all edits even after switching back to Top.
 */
export function compileTarget(
  frameId: FrameId,
  store: EditorStore,
  options: CompileOptions,
  visited = new Set<FrameId>(),
): CompileOutput {
  const warnings: string[] = [];
  const state = store.getTargetState(frameId);
  if (!state) {
    return { html: '<!DOCTYPE html><html><body></body></html>', warnings };
  }

  if (visited.has(frameId)) {
    warnings.push(`Skipped cyclic iframe reference: ${frameId}`);
    return { html: '<!DOCTYPE html><html><body></body></html>', warnings };
  }
  const nextVisited = new Set(visited);
  nextVisited.add(frameId);

  const htmlFile = state.files.find((f) => f.kind === 'html');
  let bodyHtml = htmlFile ? htmlFile.content : '';

  // Recursively embed dirty child iframes if present in the parent's current HTML
  if (state.childIds.length > 0 && bodyHtml.includes('<iframe')) {
    try {
      const tpl = document.createElement('template');
      tpl.innerHTML = bodyHtml;
      const iframes = Array.from(tpl.content.querySelectorAll(`iframe[${FRAME_ID_ATTR}]`));
      let mutated = false;

      for (const iframeEl of iframes) {
        const childId = iframeEl.getAttribute(FRAME_ID_ATTR);
        if (!childId) continue;
        if (!store.hasDirtySubtree(childId)) continue;

        const childState = store.getTargetState(childId);
        if (!childState) continue;

        const childCompiled = compileTarget(childId, store, options, nextVisited);
        warnings.push(...childCompiled.warnings);

        iframeEl.removeAttribute('src');
        iframeEl.setAttribute('srcdoc', childCompiled.html);
        mutated = true;
      }

      if (mutated) {
        bodyHtml = tpl.innerHTML;
      }
    } catch (err) {
      warnings.push(
        `Failed to inspect child iframes in ${state.label}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // Build <style> tags (keep disabled tags empty so instant CSS live-toggle works without reload)
  const cssTags = state.files
    .filter((f) => f.kind === 'css')
    .map((f) => {
      const body = f.enabled ? escapeEndTag(f.content, 'style') : '';
      return `<style ${STYLE_ID_ATTR}="${f.id}">${body}</style>`;
    })
    .join('\n');

  // Build <script> tags with optional AST instrumentation
  const jsTags = state.files
    .filter((f) => f.kind === 'js' && f.enabled)
    .map((f: EditorFile) => {
      let code = f.content;
      if (options.traceEnabled && f.traceEnabled !== false && options.instrumentScript) {
        const res = options.instrumentScript(code, {
          fileName: f.name,
          fileId: f.id,
          isModule: Boolean(f.isModule),
          frameId,
          traceWrites: options.traceWrites,
        });
        code = res.code;
        if (res.warning) {
          warnings.push(res.warning);
        }
      }
      const typeAttr = f.isModule ? ' type="module"' : '';
      return `<script${typeAttr} data-le-fid-script="${f.id}">${escapeEndTag(code, 'script')}</script>`;
    })
    .join('\n');

  const compatScript = buildCompatHookScript(frameId);
  const traceRuntimeScript =
    options.traceEnabled && options.buildTraceRuntime ? options.buildTraceRuntime(frameId) : '';

  const html = `<!DOCTYPE html><html${state.htmlAttrs}><head>${state.baseTag}${compatScript}${traceRuntimeScript}${state.headHtml}${cssTags}</head><body${state.bodyAttrs}>${bodyHtml}${jsTags}</body></html>`;

  return { html, warnings };
}
