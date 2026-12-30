import beautify from 'js-beautify';
import type { FileKind } from '../types';

/**
 * Heuristic check to detect minified or single-line packed source code.
 */
export function isLikelyMinified(code: string): boolean {
  const trimmed = code.trim();
  if (trimmed.length < 120) return false;

  const lines = trimmed.split(/\r?\n/);
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) return false;

  let maxLineLen = 0;
  let totalLen = 0;
  for (const line of nonEmptyLines) {
    const len = line.length;
    totalLen += len;
    if (len > maxLineLen) maxLineLen = len;
  }
  const avgLineLen = totalLen / nonEmptyLines.length;

  if (nonEmptyLines.length <= 3 && avgLineLen >= 120 && /[;{}>]/.test(trimmed)) return true;
  if (maxLineLen >= 400) return true;
  if (avgLineLen >= 160) return true;

  return false;
}

/**
 * Formats HTML, CSS, or JS code synchronously via js-beautify.
 */
export function formatCode(code: string, kind: FileKind): string {
  if (!code.trim()) return code;
  try {
    if (kind === 'html') {
      return beautify.html(code, {
        indent_size: 2,
        preserve_newlines: true,
        max_preserve_newlines: 2,
        wrap_line_length: 0,
        end_with_newline: false,
      });
    }
    if (kind === 'css') {
      return beautify.css(code, {
        indent_size: 2,
        newline_between_rules: true,
        end_with_newline: false,
      });
    }
    return beautify.js(code, {
      indent_size: 2,
      preserve_newlines: true,
      max_preserve_newlines: 2,
      space_in_empty_paren: false,
      end_with_newline: false,
    });
  } catch {
    return code;
  }
}
