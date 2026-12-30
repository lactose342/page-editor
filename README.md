# Web Live Editor & Debugger

閲覧中の Web ページの HTML / CSS / JS をリアルタイムに書き換え・解析できる **外部 JS ロード方式の Web ライブエディタ＆デバッガ**（`dist/live-editor.js`）と、**CSP フォールバック内蔵ブックマークレット**（`dist/bookmarklet.txt`）です。

## 主な機能

- **Shadow DOM 隔離 & アプリ側スクロール/タッチロック貫通**
  - `<x-live-editor>` + Shadow DOM (`mode: 'open'`) で元ページの CSS 干渉を遮断。
  - ホストでのバブルフェーズ `stopPropagation`（`passive: true`）に加え、親ページ（`window`/`document`/`html`/`body`）のキャプチャフェーズ `preventDefault()` 無害化ガードを搭載し、スクロールやタッチが無効化されたアプリ・ゲーム上でも確実に操作可能。
- **スマホ最適化レスポンシブ UI**
  - PC（720px 超）: 横並び分割＋ドラッグリサイズ＋展開式ディレクトリツリーサイドバー。
  - モバイル（720px 以下）: 縦並び分割（`100dvh`）＋ `visualViewport` キーボード追従＋指ドラッグリサイズ＋ `View` 3モード切替＋記号入力アクセサリバー＋スライドオーバードロワー。
- **CodeMirror 6 + 自動整形 + 3段階リセット**
  - Shadow DOM 内で動作する CodeMirror 6（HTML/CSS/JS ハイライト、行番号、コード折りたたみ、検索・置換、Tab インデント）。
  - `js-beautify` によるミニファイ自動判定＆自動整形、手動 `Format`、原文復元。
  - 誤操作防止モーダル付き3段階リセット（現在ファイル / 現在ターゲット / 完全終了して元ページへ復帰）。
- **ディレクトリツリー & `iframe` 状態永続化（再帰 `srcdoc` 合成）**
  - オリジン／パス階層のディレクトリツリー（抽出ファイル・インライン・`performance` リソース・子 iframe・CORS/サイズ超過バッジ）。
  - 同一オリジン子・孫 `iframe` の編集状態を `Map` に永続保持し、Top へ戻っても編集済み子 iframe を再帰的に `srcdoc` 合成して維持。
- **JS AST 計装トレース（Call Tree / Watch / Console 統合）**
  - `acorn` + `astring` による AST 計装（ES Modules / `async`/`await` / `class extends` / ジェネレータ対応）。
  - 関数呼び出し行は左に `[関数名]`、右揃えで `~~~.js [行]` を表示し、クリック／タップで該当行へジャンプ。
  - 循環参照・DOM 安全シリアライザ、2,000件リングバッファ、間引きスロットリング、ファイル別計装 ON/OFF、一時停止・クリア搭載。
- **CSP フォールバック内蔵ブックマークレット（3,500文字以内・ASCII のみ）**
  - 外部 `live-editor.js` の読み込みが `onerror` / `securitypolicyviolation` / 2.5秒タイムアウトで失敗すると、内蔵 Shadow DOM 簡易版エディタを自動起動。
  - 厳格な CSP / Trusted Types で `srcdoc` もブロックされた場合は Direct CSS 編集モードへ自動フォールバックし理由を表示。

## セットアップ＆ビルド

```bash
npm install

# 配信先 URL を指定してビルド（未指定時は editor.config.ts の https://YOUR_HOST/live-editor.js）
VITE_EDITOR_URL="https://your-domain.example/live-editor.js" npm run build
```

出力ファイル:
- `dist/live-editor.js` — 外部ホストに配置する単一 IIFE バンドル（外部 CDN 非依存）
- `dist/bookmarklet.txt` — ブラウザのブックマーク URL に貼り付ける `javascript:...`（ビルド時に 3,500 文字以内・ASCII のみを自動検証）

## テスト・動作確認

```bash
# 型チェック & ユニットテスト
npm run typecheck
npm test

# ローカル開発サーバで検証用テストページを開く
npm run dev
# -> http://localhost:5173/test-pages/index.html
# -> http://localhost:5173/test-pages/csp-strict.html
```
