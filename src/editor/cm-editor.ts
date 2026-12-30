import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import {
  bracketMatching,
  codeFolding,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, openSearchPanel, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { FileKind } from '../types';

const darkTheme = EditorView.theme(
  {
    '&': {
      color: '#e5e7eb',
      backgroundColor: '#16181d',
      height: '100%',
      fontSize: '13.5px',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    },
    '.cm-scroller': {
      overflow: 'auto',
      WebkitOverflowScrolling: 'touch',
      overscrollBehavior: 'contain',
      touchAction: 'pan-x pan-y',
      lineHeight: '1.55',
    },
    '.cm-content': {
      caretColor: '#38bdf8',
      padding: '8px 0 48px 0',
      minHeight: '100%',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#38bdf8',
      borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: '#264f78',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(56, 189, 248, 0.08)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(56, 189, 248, 0.14)',
      color: '#f8fafc',
    },
    '.cm-gutters': {
      backgroundColor: '#111318',
      color: '#64748b',
      borderRight: '1px solid #262b36',
      userSelect: 'none',
    },
    '.cm-foldGutter .cm-gutterElement': {
      padding: '0 4px',
      cursor: 'pointer',
      fontSize: '13px',
      minWidth: '18px',
      textAlign: 'center',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: '#1e293b',
      border: '1px solid #334155',
      color: '#94a3b8',
      borderRadius: '3px',
      padding: '0 5px',
      margin: '0 2px',
    },
    '.cm-panels': {
      backgroundColor: '#1e222a',
      color: '#e5e7eb',
      borderBottom: '1px solid #303644',
    },
    '.cm-panels.cm-panels-top': {
      borderBottom: '1px solid #303644',
    },
    '.cm-search': {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '6px',
      padding: '6px 8px',
      fontSize: '13px',
    },
    '.cm-textfield': {
      backgroundColor: '#0f1116',
      color: '#f8fafc',
      border: '1px solid #3b4252',
      borderRadius: '4px',
      padding: '4px 8px',
      fontSize: '14px',
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: '#2d3544',
      color: '#f1f5f9',
      border: '1px solid #404b5e',
      borderRadius: '4px',
      padding: '4px 8px',
      cursor: 'pointer',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'rgba(250, 204, 21, 0.22)',
    },
    '&.cm-focused .cm-matchingBracket': {
      backgroundColor: 'rgba(56, 189, 248, 0.28)',
      outline: '1px solid rgba(56, 189, 248, 0.6)',
    },
  },
  { dark: true },
);

const darkHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#c084fc' },
  { tag: [t.string, t.special(t.string), t.attributeValue], color: '#86efac' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#fbbf24' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#64748b', fontStyle: 'italic' },
  { tag: [t.variableName, t.propertyName], color: '#e2e8f0' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: '#60a5fa' },
  { tag: [t.definition(t.variableName), t.className, t.typeName], color: '#38bdf8' },
  { tag: [t.tagName], color: '#f87171' },
  { tag: [t.attributeName], color: '#fb923c' },
  { tag: [t.operator, t.punctuation], color: '#94a3b8' },
  { tag: [t.regexp], color: '#f472b6' },
]);

function getLanguageExtension(kind: FileKind): Extension {
  if (kind === 'html') return html({ autoCloseTags: true });
  if (kind === 'css') return css();
  return javascript({ jsx: true });
}

export interface CodeEditorOptions {
  parent: HTMLElement;
  shadowRoot: ShadowRoot;
  onChange: (value: string) => void;
  onRunShortcut?: () => void;
  onGlobalSearchShortcut?: () => void;
}

export class CodeEditor {
  private readonly view: EditorView;
  private readonly languageComp = new Compartment();
  private readonly wrapComp = new Compartment();
  private suppressChange = false;
  private lineWrapping = false;

  constructor(options: CodeEditorOptions) {
    const extraKeys = [];
    if (options.onRunShortcut) {
      extraKeys.push(
        {
          key: 'Mod-Enter',
          run: () => {
            options.onRunShortcut?.();
            return true;
          },
        },
        {
          key: 'Mod-s',
          run: () => {
            options.onRunShortcut?.();
            return true;
          },
        },
      );
    }
    if (options.onGlobalSearchShortcut) {
      extraKeys.push({
        key: 'Mod-Shift-f',
        run: () => {
          options.onGlobalSearchShortcut?.();
          return true;
        },
      });
    }
    const runKeymap = extraKeys.length > 0 ? keymap.of(extraKeys) : [];

    const state = EditorState.create({
      doc: '',
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        codeFolding(),
        foldGutter({
          openText: '▾',
          closedText: '▸',
        }),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        syntaxHighlighting(darkHighlight),
        darkTheme,
        this.languageComp.of(getLanguageExtension('html')),
        this.wrapComp.of([]),
        runKeymap,
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.suppressChange) {
            options.onChange(update.state.doc.toString());
          }
        }),
      ],
    });

    this.view = new EditorView({
      state,
      parent: options.parent,
      root: options.shadowRoot,
    });
  }

  public setDocument(content: string, kind: FileKind): void {
    this.suppressChange = true;
    try {
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: content },
        effects: this.languageComp.reconfigure(getLanguageExtension(kind)),
        selection: { anchor: 0 },
      });
      this.view.scrollDOM.scrollTop = 0;
      this.view.scrollDOM.scrollLeft = 0;
    } finally {
      this.suppressChange = false;
    }
  }

  public replaceContent(content: string): void {
    const cur = this.view.state.doc.toString();
    if (cur === content) return;
    this.suppressChange = true;
    try {
      this.view.dispatch({
        changes: { from: 0, to: cur.length, insert: content },
      });
    } finally {
      this.suppressChange = false;
    }
  }

  public toggleLineWrapping(): boolean {
    this.lineWrapping = !this.lineWrapping;
    this.view.dispatch({
      effects: this.wrapComp.reconfigure(this.lineWrapping ? EditorView.lineWrapping : []),
    });
    return this.lineWrapping;
  }

  public openSearch(): void {
    openSearchPanel(this.view);
    this.view.focus();
  }

  public undo(): void {
    undo(this.view);
    this.view.focus();
  }

  public redo(): void {
    redo(this.view);
    this.view.focus();
  }

  public insertText(text: string, cursorBackOffset = 0): void {
    const { from, to } = this.view.state.selection.main;
    const nextPos = from + text.length - cursorBackOffset;
    this.view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: Math.max(from, nextPos) },
    });
    this.view.focus();
  }

  public goToLine(lineNumber: number): void {
    const doc = this.view.state.doc;
    const clamped = Math.max(1, Math.min(lineNumber, doc.lines));
    const line = doc.line(clamped);
    this.view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
    this.view.focus();
  }

  public goToMatch(lineNumber: number, col: number, length: number): void {
    const doc = this.view.state.doc;
    const clamped = Math.max(1, Math.min(lineNumber, doc.lines));
    const line = doc.line(clamped);
    const from = Math.min(line.to, line.from + Math.max(0, col));
    const to = Math.min(line.to, from + Math.max(0, length));
    this.view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
    this.view.focus();
  }

  public focus(): void {
    this.view.focus();
  }

  public destroy(): void {
    this.view.destroy();
  }
}
