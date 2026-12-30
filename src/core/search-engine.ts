import type { FileKind, FrameId, TargetState } from '../types';

export interface SearchOptions {
  caseSensitive: boolean;
  regex: boolean;
  maxMatches?: number;
}

export interface SearchMatch {
  frameId: FrameId;
  frameLabel: string;
  fileId: string;
  fileName: string;
  fileKind: FileKind;
  line: number; // 1-based
  col: number; // 0-based
  length: number;
  lineText: string;
}

export interface SearchResult {
  matches: SearchMatch[];
  fileCount: number;
  truncated: boolean;
  error?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildMatcher(query: string, options: SearchOptions): { regex?: RegExp; error?: string } {
  if (!query) return {};
  try {
    const pattern = options.regex ? query : escapeRegExp(query);
    const flags = options.caseSensitive ? 'g' : 'gi';
    return { regex: new RegExp(pattern, flags) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Invalid regular expression' };
  }
}

export function searchAcrossTargets(
  targets: TargetState[],
  query: string,
  options: SearchOptions,
): SearchResult {
  if (!query) {
    return { matches: [], fileCount: 0, truncated: false };
  }
  const built = buildMatcher(query, options);
  if (built.error || !built.regex) {
    return { matches: [], fileCount: 0, truncated: false, error: built.error };
  }

  const re = built.regex;
  const maxMatches = options.maxMatches ?? 500;
  const matches: SearchMatch[] = [];
  const matchedFiles = new Set<string>();
  let truncated = false;

  outer: for (const target of targets) {
    for (const file of target.files) {
      const lines = file.content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(lineText)) !== null) {
          const matchLen = m[0].length;
          matches.push({
            frameId: target.id,
            frameLabel: target.label,
            fileId: file.id,
            fileName: file.name,
            fileKind: file.kind,
            line: i + 1,
            col: m.index,
            length: matchLen,
            lineText,
          });
          matchedFiles.add(`${target.id}:${file.id}`);
          if (matches.length >= maxMatches) {
            truncated = true;
            break outer;
          }
          // Guard against zero-length regex matches causing infinite loops
          if (matchLen === 0) {
            re.lastIndex = m.index + 1;
            if (re.lastIndex > lineText.length) break;
          }
        }
      }
    }
  }

  return {
    matches,
    fileCount: matchedFiles.size,
    truncated,
  };
}

export function replaceAllInText(
  content: string,
  query: string,
  replacement: string,
  options: SearchOptions,
): { nextContent: string; count: number; error?: string } {
  if (!query) return { nextContent: content, count: 0 };
  const built = buildMatcher(query, options);
  if (built.error || !built.regex) {
    return { nextContent: content, count: 0, error: built.error };
  }
  const re = built.regex;
  let count = 0;
  const nextContent = content.replace(re, (...args) => {
    count++;
    if (!options.regex) return replacement;
    const match = args[0] as string;
    // Let standard RegExp replacement expand $1, $&, etc.
    return match.replace(new RegExp(re.source, options.caseSensitive ? '' : 'i'), replacement);
  });
  return { nextContent, count };
}
