export const EDITOR_STYLES = `
*, *::before, *::after {
  box-sizing: border-box;
}

:host {
  color-scheme: dark;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Hiragino Sans", "Noto Sans JP", sans-serif;
  font-size: 13px;
  color: #e5e7eb;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}

.le-shell {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  background: #0d0f13;
  overflow: hidden;
  overscroll-behavior: contain;
  touch-action: auto;
}

.le-preview-pane {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: #ffffff;
  overflow: hidden;
}

.le-preview-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  background: #ffffff;
}

.le-shell.is-resizing .le-preview-frame {
  pointer-events: none !important;
}

/* Split resizer bar (PC vertical / Mobile horizontal) */
.le-resizer {
  flex: 0 0 8px;
  background: #1a1e26;
  border-left: 1px solid #2a303d;
  border-right: 1px solid #2a303d;
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  user-select: none;
  z-index: 5;
}

.le-resizer::after {
  content: "";
  width: 2px;
  height: 36px;
  border-radius: 2px;
  background: #4b5563;
  transition: background 0.15s;
}

.le-resizer:hover::after,
.le-shell.is-resizing .le-resizer::after {
  background: #38bdf8;
}

/* Right / Bottom Editor Panel */
.le-editor-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 52%;
  min-width: 280px;
  min-height: 0;
  background: #16181d;
  color: #e5e7eb;
  overflow: hidden;
  overscroll-behavior: contain;
}

/* Header */
.le-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  background: #1f232c;
  border-bottom: 1px solid #2c3240;
  min-height: 40px;
}

.le-target-select {
  flex: 1 1 120px;
  min-width: 0;
  max-width: 260px;
  height: 30px;
  background: #11141a;
  color: #f3f4f6;
  border: 1px solid #374151;
  border-radius: 5px;
  padding: 0 8px;
  font-size: 12.5px;
  outline: none;
}

.le-target-select:focus {
  border-color: #38bdf8;
}

.le-spacer {
  flex: 1 1 auto;
}

.le-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 30px;
  padding: 0 9px;
  border: 1px solid #343b4a;
  border-radius: 5px;
  background: #272c38;
  color: #e5e7eb;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  touch-action: manipulation;
  user-select: none;
}

.le-btn:hover {
  background: #323949;
}

.le-btn:active {
  transform: translateY(0.5px);
}

.le-btn-icon {
  min-width: 30px;
  padding: 0 7px;
}

.le-btn-primary {
  background: #0284c7;
  border-color: #0ea5e9;
  color: #ffffff;
}

.le-btn-primary:hover {
  background: #0369a1;
}

.le-btn-active {
  background: #1d4ed8;
  border-color: #3b82f6;
  color: #ffffff;
}

.le-btn-danger {
  background: #991b1b;
  border-color: #dc2626;
  color: #ffffff;
}

.le-btn-danger:hover {
  background: #b91c1c;
}

.le-btn-subtle {
  background: transparent;
  border-color: transparent;
  color: #cbd5e1;
}

.le-btn-subtle:hover {
  background: #2a303e;
}

/* Main workspace body (Sidebar Tree + Code/Trace area) */
.le-body {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* Directory Tree Sidebar */
.le-sidebar {
  flex: 0 0 220px;
  display: flex;
  flex-direction: column;
  background: #12141a;
  border-right: 1px solid #282e3b;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.le-sidebar.is-collapsed {
  display: none;
}

.le-sidebar-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #94a3b8;
  background: #171a22;
  border-bottom: 1px solid #252b37;
}

.le-tree-filter-wrap {
  flex: 0 0 auto;
  padding: 6px;
  background: #14171f;
  border-bottom: 1px solid #252b37;
}

.le-tree-filter {
  width: 100%;
  height: 28px;
  background: #0d1016;
  color: #f8fafc;
  border: 1px solid #334155;
  border-radius: 5px;
  padding: 0 8px;
  font-size: 12.5px;
  outline: none;
}

.le-tree-filter:focus {
  border-color: #38bdf8;
}

.le-tree-scroll {
  flex: 1 1 auto;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-x pan-y;
  padding: 6px 4px 16px;
}

.le-sidebar-footer {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid #252b37;
  background: #171a22;
}

.le-sidebar-footer-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.le-sidebar-backdrop {
  display: none;
}

.le-tree-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  color: #cbd5e1;
  user-select: none;
  white-space: nowrap;
}

.le-tree-row:hover {
  background: #1e2330;
}

.le-tree-row.is-active {
  background: rgba(56, 189, 248, 0.18);
  color: #f8fafc;
}

.le-tree-row.is-readonly {
  color: #7c879b;
  cursor: default;
}

.le-tree-row.is-disabled .le-tree-name {
  text-decoration: line-through;
  opacity: 0.55;
}

.le-tree-caret {
  width: 12px;
  text-align: center;
  color: #64748b;
  flex-shrink: 0;
}

.le-tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.le-tree-badges {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.le-dot-dirty {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #38bdf8;
  display: inline-block;
}

.le-badge {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  background: #272d3b;
  color: #94a3b8;
  border: 1px solid #374151;
}

.le-badge-warn {
  background: rgba(234, 179, 8, 0.14);
  color: #fbbf24;
  border-color: rgba(234, 179, 8, 0.35);
}

.le-badge-err {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.35);
}

.le-badge-ok {
  background: rgba(34, 197, 94, 0.14);
  color: #86efac;
  border-color: rgba(34, 197, 94, 0.35);
}

/* Main Column (Tabs + Options + Editor/Trace + Errors) */
.le-main-col {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* File Tabs */
.le-tabs {
  flex: 0 0 auto;
  display: flex;
  align-items: stretch;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-x: contain;
  background: #1a1d24;
  border-bottom: 1px solid #2a303d;
  scrollbar-width: thin;
}

.le-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 11px;
  border: 0;
  border-right: 1px solid #262b36;
  border-top: 2px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  touch-action: manipulation;
}

.le-tab:hover {
  background: #212630;
  color: #e2e8f0;
}

.le-tab.is-active {
  background: #16181d;
  color: #ffffff;
  border-top-color: #38bdf8;
}

.le-tab.is-disabled {
  opacity: 0.48;
  text-decoration: line-through;
}

/* Options / Toolbar */
.le-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: #1c2028;
  border-bottom: 1px solid #2a303d;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  white-space: nowrap;
}

.le-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #cbd5e1;
  cursor: pointer;
  user-select: none;
  padding: 2px 4px;
}

.le-check input {
  accent-color: #38bdf8;
  margin: 0;
  width: 14px;
  height: 14px;
}

/* Status Banner (Unfetched / Cross-origin / Warnings) */
.le-notice-bar {
  flex: 0 0 auto;
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 10px;
  background: #2a2114;
  border-bottom: 1px solid #59431d;
  color: #fde68a;
  font-size: 11.5px;
}

.le-notice-bar.is-visible {
  display: flex;
}

/* Editor / Trace Container */
.le-workspace-view {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.le-cm-host {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.le-cm-host > .cm-editor {
  flex: 1 1 auto;
  min-height: 0;
}

.le-cm-host.is-hidden {
  display: none;
}

/* Mobile Symbol Input Accessory Bar */
.le-accessory-bar {
  display: none;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  padding: 5px 6px;
  background: #1a1e26;
  border-top: 1px solid #2b3240;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-x: contain;
}

.le-accessory-bar.is-visible {
  display: flex;
}

.le-acc-key {
  flex: 0 0 auto;
  min-width: 34px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid #333b4a;
  border-radius: 5px;
  background: #252b37;
  color: #f1f5f9;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
}

.le-acc-key:active {
  background: #38bdf8;
  color: #09101a;
}

/* Error Panel */
.le-error-panel {
  flex: 0 0 auto;
  display: none;
  flex-direction: column;
  max-height: 110px;
  background: #2a1215;
  border-top: 1px solid #6b2128;
  color: #fecaca;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
}

.le-error-panel.is-visible {
  display: flex;
}

.le-error-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 3px 8px;
  background: #3b171b;
  font-size: 11px;
  font-weight: 600;
}

.le-error-list {
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  padding: 4px 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

/* Trace & Search Panels */
.le-trace-panel,
.le-search-panel {
  display: none;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: #13161c;
}

.le-trace-panel.is-visible,
.le-search-panel.is-visible {
  display: flex;
}

.le-search-controls {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 8px;
  background: #1a1e26;
  border-bottom: 1px solid #2a303d;
}

.le-search-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.le-search-hit {
  cursor: pointer;
}

.le-search-snippet {
  color: #cbd5e1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.le-search-mark {
  background: rgba(250, 204, 21, 0.34);
  color: #fef08a;
  border-radius: 2px;
  padding: 0 1px;
}

.le-trace-controls {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  background: #1a1e26;
  border-bottom: 1px solid #2a303d;
}

.le-trace-filter {
  flex: 1 1 120px;
  min-width: 100px;
  height: 28px;
  background: #0f1218;
  color: #f8fafc;
  border: 1px solid #334155;
  border-radius: 5px;
  padding: 0 8px;
  font-size: 12.5px;
  outline: none;
}

.le-trace-filter:focus {
  border-color: #38bdf8;
}

.le-trace-tabs {
  display: inline-flex;
  border: 1px solid #334155;
  border-radius: 5px;
  overflow: hidden;
}

.le-trace-subtab {
  height: 28px;
  padding: 0 9px;
  border: 0;
  background: #1f2430;
  color: #94a3b8;
  font-size: 11.5px;
  cursor: pointer;
  touch-action: manipulation;
}

.le-trace-subtab.is-active {
  background: #0284c7;
  color: #ffffff;
}

.le-trace-status {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  background: #171b22;
  border-bottom: 1px solid #242a36;
  font-size: 11px;
  color: #94a3b8;
}

.le-trace-list {
  flex: 1 1 auto;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-x pan-y;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  padding: 4px 0 24px;
}

.le-trace-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 10px;
  border-bottom: 1px solid rgba(51, 65, 85, 0.25);
  line-height: 1.45;
}

.le-trace-row:hover {
  background: rgba(56, 189, 248, 0.08);
}

.le-trace-main {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
}

.le-trace-toggle {
  flex: 0 0 14px;
  color: #64748b;
  cursor: pointer;
  user-select: none;
  text-align: center;
}

.le-trace-fn {
  color: #60a5fa;
  font-weight: 600;
  white-space: nowrap;
}

.le-trace-var {
  color: #c084fc;
  font-weight: 600;
  white-space: nowrap;
}

.le-trace-detail {
  color: #cbd5e1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
}

.le-trace-dur {
  color: #94a3b8;
  font-size: 11px;
  white-space: nowrap;
}

.le-trace-loc {
  margin-left: auto;
  text-align: right;
  flex-shrink: 0;
  color: #7dd3fc;
  font-size: 11.5px;
  white-space: nowrap;
  cursor: pointer;
  opacity: 0.9;
}

.le-trace-loc:hover {
  text-decoration: underline;
  opacity: 1;
}

.le-trace-console-warn .le-trace-detail {
  color: #fbbf24;
}

.le-trace-console-error .le-trace-detail,
.le-trace-err-text {
  color: #f87171;
}

/* View Modes */
.le-shell.mode-editor .le-preview-pane,
.le-shell.mode-editor .le-resizer {
  display: none !important;
}

.le-shell.mode-editor .le-editor-pane {
  width: 100% !important;
  height: 100% !important;
  min-width: 0 !important;
}

.le-shell.mode-preview .le-editor-pane,
.le-shell.mode-preview .le-resizer {
  display: none !important;
}

.le-shell.mode-hidden .le-editor-pane,
.le-shell.mode-hidden .le-resizer {
  display: none !important;
}

/* Floating restore pill in preview-fullscreen mode */
.le-float-pill {
  display: none;
  position: fixed;
  right: 12px;
  bottom: calc(14px + env(safe-area-inset-bottom, 0px));
  z-index: 20;
  gap: 6px;
  padding: 6px;
  border-radius: 999px;
  background: rgba(17, 20, 26, 0.92);
  border: 1px solid #38bdf8;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
}

.le-shell.mode-preview .le-float-pill {
  display: inline-flex;
}

/* Modal */
.le-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(0, 0, 0, 0.65);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.le-modal-card {
  width: 100%;
  max-width: 380px;
  background: #1c2028;
  border: 1px solid #334155;
  border-radius: 10px;
  padding: 16px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
  color: #f1f5f9;
}

.le-modal-title {
  font-size: 15px;
  font-weight: 700;
  margin-bottom: 8px;
}

.le-modal-msg {
  font-size: 13px;
  line-height: 1.5;
  color: #cbd5e1;
  margin-bottom: 16px;
  white-space: pre-line;
}

.le-modal-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}

/* Dropdown menu for Reset */
.le-menu-wrap {
  position: relative;
}

.le-menu-pop {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 30;
  min-width: 210px;
  background: #1e232d;
  border: 1px solid #374151;
  border-radius: 8px;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
  padding: 4px;
  display: none;
  flex-direction: column;
  gap: 2px;
}

.le-menu-pop.is-open {
  display: flex;
}

.le-menu-item {
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #e5e7eb;
  font-size: 12.5px;
  cursor: pointer;
  touch-action: manipulation;
}

.le-menu-item:hover {
  background: #2b3242;
}

.le-menu-item.is-danger {
  color: #fca5a5;
}

.le-menu-item.is-danger:hover {
  background: rgba(220, 38, 38, 0.22);
}

/* ==================== Mobile Optimization (<= 720px) ==================== */
@media (max-width: 720px) {
  .le-shell {
    flex-direction: column;
  }

  .le-resizer {
    flex: 0 0 14px;
    border-left: 0;
    border-right: 0;
    border-top: 1px solid #2a303d;
    border-bottom: 1px solid #2a303d;
    cursor: row-resize;
  }

  .le-resizer::after {
    width: 44px;
    height: 4px;
  }

  .le-editor-pane {
    width: 100% !important;
    min-width: 0;
    height: 58%;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }

  .le-header {
    padding: 5px 6px;
    gap: 5px;
    min-height: 46px;
  }

  .le-btn {
    height: 36px;
    padding: 0 10px;
    font-size: 12.5px;
  }

  .le-btn-icon {
    min-width: 36px;
    padding: 0 8px;
  }

  .le-target-select {
    height: 36px;
    font-size: 14px;
    max-width: none;
  }

  .le-tab {
    padding: 9px 13px;
    font-size: 13px;
  }

  .le-toolbar {
    padding: 6px 6px;
    gap: 6px;
  }

  .le-check {
    font-size: 13px;
    padding: 4px 6px;
  }

  .le-check input {
    width: 16px;
    height: 16px;
  }

  .le-trace-filter,
  .le-tree-filter {
    height: 36px;
    font-size: 15px;
  }

  .le-trace-subtab {
    height: 34px;
    padding: 0 11px;
    font-size: 12.5px;
  }

  .le-trace-row {
    padding: 7px 10px;
    font-size: 12.5px;
  }

  /* Slide-over drawer for Directory Tree on mobile */
  .le-sidebar {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: min(82vw, 300px);
    z-index: 25;
    box-shadow: 8px 0 28px rgba(0, 0, 0, 0.65);
  }

  .le-sidebar-backdrop.is-visible {
    display: block;
    position: absolute;
    inset: 0;
    z-index: 24;
    background: rgba(0, 0, 0, 0.55);
  }

  .le-tree-row {
    padding: 8px 8px;
    font-size: 13.5px;
  }

  .le-acc-key {
    min-width: 38px;
    height: 36px;
    font-size: 14px;
  }

  .le-menu-item {
    padding: 11px 12px;
    font-size: 13.5px;
  }
}
`;
