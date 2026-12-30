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

  const remaining = EDITOR_CONFIG.bookmarkletMaxChars - bookmarklet.length;
  console.log(
    `✓ Built dist/bookmarklet.txt (${bookmarklet.length} / ${EDITOR_CONFIG.bookmarkletMaxChars} chars, ASCII-only, margin: ${remaining} chars)`,
  );
  console.log(`  Target script URL: ${EDITOR_CONFIG.editorScriptUrl}`);
}

buildBookmarklet().catch((err) => {
  console.error('Failed to build bookmarklet:', err);
  process.exit(1);
});
