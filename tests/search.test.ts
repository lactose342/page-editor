import { describe, expect, it } from 'vitest';
import { replaceAllInText, searchAcrossTargets } from '../src/core/search-engine';
import type { TargetState } from '../src/types';

function makeTarget(id: string, files: Array<{ id: string; name: string; kind: 'html' | 'css' | 'js'; content: string }>): TargetState {
  const mapped = files.map((f) => ({
    ...f,
    virtualPath: `https://example.com/${f.name}`,
    isInline: false,
    rawContent: f.content,
    initialContent: f.content,
    isFormatted: false,
    wasMinified: false,
    enabled: true,
    dirty: false,
  }));
  return {
    id,
    parentId: null,
    childIds: [],
    label: id,
    url: 'https://example.com/',
    baseHref: 'https://example.com/',
    htmlAttrs: '',
    bodyAttrs: '',
    headHtml: '',
    baseTag: '',
    files: mapped,
    activeFileId: mapped[0].id,
    nextFileSeq: 10,
    dirty: false,
    initialSnapshot: { files: mapped.map((f) => ({ ...f })), nextFileSeq: 10 },
    unfetchedResources: [],
    crossOriginFrames: [],
    observedResources: [],
  };
}

describe('Cross-file Search & Replace Engine', () => {
  const target = makeTarget('top', [
    { id: 'f0', kind: 'html', name: 'index.html', content: '<div class="hero">Hello Hero</div>' },
    { id: 'f1', kind: 'css', name: 'style.css', content: '.hero {\n  color: red;\n}\n.HeroTitle { color: blue; }' },
    { id: 'f2', kind: 'js', name: 'app.js', content: 'const heroCount = 1;\nfunction initHero() { return heroCount + 1; }' },
  ]);

  it('finds case-insensitive matches across HTML, CSS, and JS files with line/col', () => {
    const res = searchAcrossTargets([target], 'hero', { caseSensitive: false, regex: false });
    expect(res.error).toBeUndefined();
    expect(res.fileCount).toBe(3);
    expect(res.matches.length).toBe(7);
    expect(res.matches[0]).toMatchObject({ fileName: 'index.html', line: 1, col: 12, length: 4 });
  });

  it('supports case-sensitive and regex searches cleanly', () => {
    const cs = searchAcrossTargets([target], 'Hero', { caseSensitive: true, regex: false });
    expect(cs.matches.length).toBe(3);

    const rx = searchAcrossTargets([target], 'color:\\s*(red|blue)', { caseSensitive: false, regex: true });
    expect(rx.matches.length).toBe(2);
    expect(rx.matches[0].fileName).toBe('style.css');
    expect(rx.matches[0].line).toBe(2);
    expect(rx.matches[1].line).toBe(4);
  });

  it('handles invalid regex gracefully without throwing', () => {
    const bad = searchAcrossTargets([target], '[unclosed', { caseSensitive: false, regex: true });
    expect(bad.error).toBeDefined();
    expect(bad.matches).toEqual([]);
  });

  it('replaces matches accurately in both plain and regex mode', () => {
    const plain = replaceAllInText('foo Bar foo', 'foo', 'baz', { caseSensitive: true, regex: false });
    expect(plain).toEqual({ nextContent: 'baz Bar baz', count: 2 });

    const rx = replaceAllInText('item-12 item-34', 'item-(\\d+)', 'id_$1', { caseSensitive: false, regex: true });
    expect(rx).toEqual({ nextContent: 'id_12 id_34', count: 2 });
  });
});
