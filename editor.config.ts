/**
 * Central deployment & runtime configuration for Web Live Editor.
 * Override EDITOR_SCRIPT_URL at build time via environment variable `VITE_EDITOR_URL`.
 */
export const EDITOR_CONFIG = {
  /** Default external URL loaded by dist/bookmarklet.txt */
  editorScriptUrl:
    (typeof process !== 'undefined' && process.env?.VITE_EDITOR_URL) ||
    'https://lactose342.github.io/page-editor/live-editor.js',

  /** Bookmarklet constraints (Android Chrome sync safe) */
  bookmarkletMaxChars: 3500,
  bookmarkletTimeoutMs: 2500,

  /** Maximum external CSS/JS file size to fetch and inline for editing (bytes/chars) */
  maxFetchBytes: 500_000,

  /** Debounce delays (ms) for full srcdoc recompilation */
  debounceHtmlMs: 350,
  debounceJsMs: 600,

  /** Trace safety limits */
  traceMaxEvents: 2000,
  traceThrottleWindowMs: 100,
  traceMaxEventsPerWindow: 150,
  traceFlushIntervalMs: 50,
} as const;
