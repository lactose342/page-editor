import { describe, expect, it } from 'vitest';
import { FRAME_ID_ATTR } from '../src/config';
import { compileTarget } from '../src/core/compiler';
import { rewriteCssUrls } from '../src/core/extractor';
import { formatCode, isLikelyMinified } from '../src/core/formatter';
import { EditorStore } from '../src/core/store';
import { buildDirectoryTree } from '../src/core/tree-builder';
import type { EditorFile, TargetDescriptor, TargetState } from '../src/types';

function makeFile(overrides: Partial<EditorFile> & Pick<EditorFile, 'id' | 'kind' | 'name' | 'content'>): EditorFile {
  return {
    virtualPath: `https://example.com/${overrides.name}`,
    isInline: false,
    rawContent: overrides.content,
    initialContent: overrides.content,
    isFormatted: false,
    wasMinified: false,
    enabled: true,
    dirty: false,
    ...overrides,
  };
}

function makeTargetState(params: {
  id: string;
  parentId: string | null;
  childIds: string[];
  html: string;
  css?: string;
  js?: string;
}): TargetState {
  const files: EditorFile[] = [
    makeFile({ id: 'f0', kind: 'html', name: `${params.id}.html`, content: params.html }),
  ];
  if (params.css !== undefined) {
    files.push(makeFile({ id: 'f1', kind: 'css', name: `${params.id}.css`, content: params.css }));
  }
  if (params.js !== undefined) {
    files.push(
      makeFile({
        id: 'f2',
        kind: 'js',
        name: `${params.id}.js`,
        content: params.js,
        isModule: false,
        traceEnabled: true,
      }),
    );
  }
  return {
    id: params.id,
    parentId: params.parentId,
    childIds: params.childIds,
    label: params.id,
    url: `https://example.com/${params.id}.html`,
    baseHref: `https://example.com/${params.id}.html`,
    htmlAttrs: '',
    bodyAttrs: '',
    headHtml: '',
    baseTag: `<base href="https://example.com/${params.id}.html">`,
    files,
    activeFileId: 'f0',
    nextFileSeq: 10,
    dirty: false,
    initialSnapshot: {
      files: files.map((f) => ({ ...f })),
      nextFileSeq: 10,
    },
    unfetchedResources: [],
    crossOriginFrames: [],
    observedResources: [],
  };
}

describe('formatter & minified detection', () => {
  it('detects single-line minified JS and formats it cleanly', () => {
    const minified =
      'function calc(a,b){const items=[1,2,3,4,5,6,7,8,9,10];let sum=0;for(let i=0;i<items.length;i++){sum+=items[i]*a+b;}return{total:sum,avg:sum/items.length,label:"result-"+sum};}console.log(calc(2,3));';
    expect(isLikelyMinified(minified)).toBe(true);
    const pretty = formatCode(minified, 'js');
    expect(pretty.split('\n').length).toBeGreaterThan(5);
  });

  it('does not flag normal multi-line code as minified', () => {
    const normal = `function greet(name) {\n  return "Hello " + name;\n}\nconsole.log(greet("world"));\n`;
    expect(isLikelyMinified(normal)).toBe(false);
  });
});

describe('CSS relative URL rewriting', () => {
  it('rewrites relative paths while keeping data:, http:, and # intact', () => {
    const css = `
      .a { background: url('../img/bg.png'); }
      .b { background: url("data:image/png;base64,AAA"); }
      .c { background: url(https://cdn.test/x.svg); }
      .d { clip-path: url(#mask1); }
    `;
    const out = rewriteCssUrls(css, 'https://site.example/assets/css/main.css');
    expect(out).toContain("url('https://site.example/assets/img/bg.png')");
    expect(out).toContain('url("data:image/png;base64,AAA")');
    expect(out).toContain('url(https://cdn.test/x.svg)');
    expect(out).toContain('url(#mask1)');
  });
});

describe('EditorStore reset & dirty tracking', () => {
  it('supports Tier 1 (current file) and Tier 2 (current target) reset', () => {
    const store = new EditorStore();
    const top = makeTargetState({
      id: 'top',
      parentId: null,
      childIds: [],
      html: '<h1>Hello</h1>',
      css: 'h1 { color: red; }',
    });
    store.setTargetState(top);

    // Edit HTML and add a new JS file
    store.updateFileContent('f0', '<h1>Edited</h1>');
    const added = store.addNewFile('js');
    expect(added).toBeDefined();
    expect(store.getTargetState('top')?.dirty).toBe(true);
    expect(store.getTargetState('top')?.files.length).toBe(3);

    // Tier 1 reset on HTML file
    store.setActiveFile('f0');
    store.resetCurrentFile('top');
    expect(store.getTargetState('top')?.files[0].content).toBe('<h1>Hello</h1>');
    // Still dirty because added file exists
    expect(store.getTargetState('top')?.dirty).toBe(true);

    // Tier 2 reset restores whole target
    store.resetCurrentTarget('top');
    expect(store.getTargetState('top')?.files.length).toBe(2);
    expect(store.getTargetState('top')?.dirty).toBe(false);
  });
});

describe('Phase 3: iframe persistence & recursive srcdoc composition', () => {
  it('embeds edited child & grandchild iframes recursively when rendering Top', () => {
    const store = new EditorStore();
    const top = makeTargetState({
      id: 'top',
      parentId: null,
      childIds: ['f-0'],
      html: `<main>Top<iframe id="child" src="/child.html" ${FRAME_ID_ATTR}="f-0"></iframe></main>`,
    });
    const child = makeTargetState({
      id: 'f-0',
      parentId: 'top',
      childIds: ['f-0-0'],
      html: `<section>Child<iframe id="grand" src="/grand.html" ${FRAME_ID_ATTR}="f-0-0"></iframe></section>`,
      css: 'section { padding: 8px; }',
    });
    const grand = makeTargetState({
      id: 'f-0-0',
      parentId: 'f-0',
      childIds: [],
      html: '<p>Original Grandchild</p>',
      css: 'p { color: blue; }',
    });

    store.setTargetState(top);
    store.setTargetState(child);
    store.setTargetState(grand);

    // Edit ONLY grandchild, then switch back to Top
    store.activeTargetId = 'f-0-0';
    store.updateFileContent('f0', '<p>Edited Grandchild!</p>', 'f-0-0');
    store.activeTargetId = 'top';

    expect(store.hasDirtySubtree('f-0-0')).toBe(true);
    expect(store.hasDirtySubtree('f-0')).toBe(true);
    expect(store.hasDirtySubtree('top')).toBe(true);

    const compiledTop = compileTarget('top', store, { traceEnabled: false });
    const parsedTop = new DOMParser().parseFromString(compiledTop.html, 'text/html');
    const childIframe = parsedTop.querySelector(`iframe[${FRAME_ID_ATTR}="f-0"]`);
    expect(childIframe).not.toBeNull();
    expect(childIframe?.getAttribute('src')).toBeNull();

    const childSrcdoc = childIframe?.getAttribute('srcdoc') || '';
    expect(childSrcdoc).toContain('section { padding: 8px; }');

    const parsedChild = new DOMParser().parseFromString(childSrcdoc, 'text/html');
    const grandIframe = parsedChild.querySelector(`iframe[${FRAME_ID_ATTR}="f-0-0"]`);
    expect(grandIframe).not.toBeNull();
    expect(grandIframe?.getAttribute('src')).toBeNull();

    const grandSrcdoc = grandIframe?.getAttribute('srcdoc') || '';
    expect(grandSrcdoc).toContain('Edited Grandchild!');
    expect(grandSrcdoc).toContain('p { color: blue; }');
  });

  it('respects user deleting an iframe tag in parent HTML without restoring it', () => {
    const store = new EditorStore();
    const top = makeTargetState({
      id: 'top',
      parentId: null,
      childIds: ['f-0'],
      html: `<div><iframe ${FRAME_ID_ATTR}="f-0" src="/child.html"></iframe></div>`,
    });
    const child = makeTargetState({
      id: 'f-0',
      parentId: 'top',
      childIds: [],
      html: '<p>Edited child</p>',
    });
    store.setTargetState(top);
    store.setTargetState(child);
    store.updateFileContent('f0', '<p>Changed</p>', 'f-0');

    // User deletes the <iframe> from Top HTML
    store.updateFileContent('f0', '<div>No iframe anymore</div>', 'top');
    const compiledTop = compileTarget('top', store, { traceEnabled: false });
    expect(compiledTop.html).not.toContain('<iframe');
    expect(compiledTop.html).toContain('No iframe anymore');
  });
});

describe('Directory tree builder', () => {
  it('organizes files, unfetched resources, observed resources, and iframes into a tree', () => {
    const top = makeTargetState({
      id: 'top',
      parentId: null,
      childIds: ['f-0'],
      html: '<div>Hi</div>',
      css: 'body{}',
    });
    top.unfetchedResources.push({
      kind: 'js',
      url: 'https://cdn.other.com/lib/big.js',
      reason: 'cors',
    });
    top.crossOriginFrames.push({
      id: 'f-1',
      src: 'https://ads.example.net/banner',
      label: 'Top > iframe[2]',
    });

    const descriptors = new Map<string, TargetDescriptor>();
    const targets = new Map<string, TargetState>([['top', top]]);
    const tree = buildDirectoryTree(top, descriptors, targets, (id) => id === 'f-0');

    const origins = tree.map((n) => n.name);
    expect(origins).toContain('https://example.com');
    expect(origins).toContain('https://cdn.other.com');
    expect(origins).toContain('__iframes__');
  });
});
