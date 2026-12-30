import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { minify } from 'terser';
import { EDITOR_CONFIG } from '../editor.config';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const entryPath = resolve(rootDir, 'src/bookmarklet/loader.ts');
const outPath = resolve(rootDir, 'dist/bookmarklet.txt');

async function buildBookmarklet(): Promise<void> {
  const esbuildRes = await build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2020',
    minify: false,
    define: {
      __LE_EDITOR_URL__: JSON.stringify(EDITOR_CONFIG.editorScriptUrl),
      __LE_TIMEOUT_MS__: String(EDITOR_CONFIG.bookmarkletTimeoutMs),
    },
  });

  const bundledJs = esbuildRes.outputFiles[0]?.text;
  if (!bundledJs) {
    throw new Error('esbuild produced no output for bookmarklet loader');
  }

  const terserRes = await minify(bundledJs, {
    compress: {
      ecma: 2020,
      passes: 3,
      unsafe: true,
      unsafe_arrows: true,
      unsafe_methods: true,
      drop_console: true,
      booleans_as_integers: false,
    },
    mangle: {
      toplevel: true,
    },
    format: {
      ascii_only: true,
      semicolons: true,
      comments: false,
    },
  });

  const minified = (terserRes.code || '')
    .replace(/^"use strict";?/, '')
    .replace(/[\r\n]+/g, '')
    .trim();
  if (!minified) {
    throw new Error('terser produced empty output for bookmarklet loader');
  }

  const bookmarklet = `javascript:${minified}`;

  // Strict validation: ASCII-only & <= 3,500 characters (Android bookmark sync limit)
  if (!/^[\x20-\x7E]+$/.test(bookmarklet)) {
    const badChars = bookmarklet.match(/[^\x20-\x7E]/g) || [];
    throw new Error(
      `Bookmarklet contains non-ASCII characters: ${JSON.stringify(badChars.slice(0, 10))}`,
    );
  }

  if (bookmarklet.length > EDITOR_CONFIG.bookmarkletMaxChars) {
    console.error('Minified preview:\n' + bookmarklet);
    throw new Error(
      `Bookmarklet exceeds ${EDITOR_CONFIG.bookmarkletMaxChars} char limit: got ${bookmarklet.length} chars`,
    );
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, bookmarklet, 'utf8');

  // Generate GitHub Pages landing / bookmarklet installer page (dist/index.html)
  const htmlEscape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const installerHtml = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Web Live Editor - Bookmarklet Installer</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0f172a; color: #e2e8f0; line-height: 1.6;
    }
    .wrap { max-width: 720px; margin: 0 auto; }
    .card {
      background: #1e293b; border: 1px solid #334155;
      border-radius: 12px; padding: 20px; margin-bottom: 16px;
    }
    h1 { margin: 0 0 8px; font-size: 22px; color: #38bdf8; }
    h2 { margin: 0 0 10px; font-size: 16px; color: #f8fafc; }
    .meta { font-size: 13px; color: #94a3b8; margin-bottom: 14px; word-break: break-all; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    .btn, .bm-link {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 10px 16px; border-radius: 8px; border: 0;
      font-size: 14px; font-weight: 600; cursor: pointer; text-decoration: none;
    }
    .btn-primary { background: #0284c7; color: #fff; }
    .btn-primary:hover { background: #0369a1; }
    .bm-link { background: #059669; color: #fff; }
    .btn-sec { background: #334155; color: #f1f5f9; }
    textarea {
      width: 100%; height: 140px; padding: 10px;
      background: #0b1120; color: #93c5fd; border: 1px solid #334155;
      border-radius: 8px; font: 12px/1.4 monospace; resize: vertical;
    }
    ol { padding-left: 20px; margin: 8px 0 0; font-size: 14px; color: #cbd5e1; }
    li { margin-bottom: 6px; }
    code { background: #0b1120; padding: 2px 5px; border-radius: 4px; color: #7dd3fc; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Web Live Editor &amp; Debugger</h1>
      <div class="meta">
        Script URL: <code>${htmlEscape(EDITOR_CONFIG.editorScriptUrl)}</code><br />
        Bookmarklet size: <strong>${bookmarklet.length} / ${EDITOR_CONFIG.bookmarkletMaxChars} chars</strong> (ASCII-only, CSP fallback built-in)
      </div>
      <div class="actions">
        <button id="copy-btn" class="btn btn-primary" type="button">Copy Bookmarklet</button>
        <a class="bm-link" href="${htmlEscape(bookmarklet)}">LiveEditor (PCはブックマークバーへドラッグ)</a>
        <button id="try-btn" class="btn btn-sec" type="button">このページで今すぐ試す</button>
      </div>
      <textarea id="bm-code" readonly>${htmlEscape(bookmarklet)}</textarea>
    </div>

    <div class="card">
      <h2>スマホ（Android Chrome）での登録＆起動手順</h2>
      <ol>
        <li>上の <strong>Copy Bookmarklet</strong> をタップしてコピーします。</li>
        <li>適当なページをブックマークし、ブックマークを編集して名前を <code>LiveEditor</code>、URL 欄にコピーした文字列を貼り付けて保存します（PC Chrome と同期しても OK）。</li>
        <li>編集したいページを開いた状態で、<strong>アドレスバーに <code>LiveEditor</code> と入力</strong>し、候補の星マーク付きブックマークをタップして起動します。</li>
      </ol>
    </div>
  </div>
  <script>
    const ta = document.getElementById('bm-code');
    const copyBtn = document.getElementById('copy-btn');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(ta.value);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => (copyBtn.textContent = 'Copy Bookmarklet'), 1800);
      } catch {
        ta.select();
        document.execCommand('copy');
        copyBtn.textContent = 'Copied!';
        setTimeout(() => (copyBtn.textContent = 'Copy Bookmarklet'), 1800);
      }
    });
    document.getElementById('try-btn').addEventListener('click', () => {
      const s = document.createElement('script');
      s.src = './live-editor.js';
      document.head.appendChild(s);
    });
  </script>
</body>
</html>
`;
  writeFileSync(resolve(rootDir, 'dist/index.html'), installerHtml, 'utf8');

  const remaining = EDITOR_CONFIG.bookmarkletMaxChars - bookmarklet.length;
  console.log(
    `✓ Built dist/bookmarklet.txt (${bookmarklet.length} / ${EDITOR_CONFIG.bookmarkletMaxChars} chars, ASCII-only, margin: ${remaining} chars)`,
  );
  console.log(`✓ Built dist/index.html (Bookmarklet Installer Page)`);
  console.log(`  Target script URL: ${EDITOR_CONFIG.editorScriptUrl}`);
}

buildBookmarklet().catch((err) => {
  console.error('Failed to build bookmarklet:', err);
  process.exit(1);
});
