// The read-only CodeMirror setup shared by the diff (story 2.1) and the file view (story 3.1): the
// theme's syntax colours, a language by file extension, wrapped lines that never scroll sideways,
// and updates applied as edits so the reader's place stays put.
import type { Extension } from '@codemirror/state'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { diff as diffTexts } from '@codemirror/merge'
import { tags as t } from '@lezer/highlight'

/** The language pack for a file name, loaded on demand. */
export async function codeLanguage(path: string): Promise<Extension> {
  const ext = path.toLowerCase().split('.').pop() ?? ''
  switch (ext) {
    case 'js': case 'mjs': case 'cjs': case 'jsx':
      return (await import('@codemirror/lang-javascript')).javascript({ jsx: true })
    case 'ts': case 'mts': case 'cts':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true })
    case 'tsx':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })
    case 'vue': return (await import('@codemirror/lang-vue')).vue()
    case 'css': return (await import('@codemirror/lang-css')).css()
    case 'html': case 'htm': return (await import('@codemirror/lang-html')).html()
    case 'json': return (await import('@codemirror/lang-json')).json()
    case 'md': case 'markdown': return (await import('@codemirror/lang-markdown')).markdown()
    case 'py': return (await import('@codemirror/lang-python')).python()
    default: return []
  }
}

// Syntax colours from the theme's own roles (DESIGN.md tokens).
const codeHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--accent)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--status-add)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--status-waiting)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--ink-secondary)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--status-waiting)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName)], color: 'var(--ink-strong)' },
  { tag: [t.tagName], color: 'var(--status-remove)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--ink-primary)' },
  { tag: [t.heading], color: 'var(--ink-strong)', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: [t.emphasis], fontStyle: 'italic' },
  { tag: [t.strong], fontWeight: 'bold' },
])

/** A theme colour at `pct` strength over the surface. */
export const codeTint = (v: string, pct: number) => `color-mix(in srgb, var(${v}) ${pct}%, transparent)`

const codeTheme = EditorView.theme({
  '&': { color: 'var(--ink-primary)', backgroundColor: 'var(--surface-base)', height: '100%', fontSize: '0.875rem' },
  '&.cm-focused': { outline: 'none' },
  // Wrapped lines: no sideways scrolling on the phone (E03-REQ-02).
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5', overflowX: 'hidden' },
  '.cm-content': { padding: '0 0 var(--s4)' },
  '.cm-line': { padding: '0 var(--s2)' },
  '.cm-gutters': { backgroundColor: 'var(--surface-sunken)', border: 'none' },
  // A text search's hit (story 3.2): the line marked in a neutral tint, with a bar so colour is not the only signal.
  '.cm-line.cm-hit-line': { backgroundColor: codeTint('--ink-strong', 12), boxShadow: 'inset 3px 0 0 var(--ink-secondary)' },
}, { dark: true })

/** A read-only, wrapped, themed code view; `label` is its accessible name. Add the language with `codeLanguage`. */
export function readOnlyCode(label: string): Extension[] {
  return [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ 'aria-label': label }),
    syntaxHighlighting(codeHighlight),
    codeTheme,
  ]
}

/** Line ends as CodeMirror keeps them. */
export const normText = (s: string | null) => (s ?? '').replace(/\r\n?/g, '\n')

/** The edits turning `a` into `b`, range by range (one big replacement would lose the scroll place), or null when equal. */
export function textEdits(a: string, b: string) {
  if (a === b) return null
  return diffTexts(a, b, { timeout: 200 }).map(c => ({ from: c.fromA, to: c.toA, insert: b.slice(c.fromB, c.toB) }))
}

/** Marks one line (1-based; null clears). The mark stays on that line number when the text changes. */
export const setMarkedLine = StateEffect.define<number | null>()
const hitLine = Decoration.line({ class: 'cm-hit-line' })
const lineDeco = (state: EditorState, line: number | null): DecorationSet =>
  line && line <= state.doc.lines ? Decoration.set([hitLine.range(state.doc.line(line).from)]) : Decoration.none

/** The marked line of a text search's hit (story 3.2): set with `setMarkedLine`. */
export const markedLine = StateField.define<{ line: number | null, deco: DecorationSet }>({
  create: () => ({ line: null, deco: Decoration.none }),
  update(v, tr) {
    let line = v.line
    for (const e of tr.effects) if (e.is(setMarkedLine)) line = e.value
    // A resend of the file keeps the mark on the same line number (not where the edit moved it).
    return line === v.line && !tr.docChanged ? v : { line, deco: lineDeco(tr.state, line) }
  },
  provide: f => EditorView.decorations.from(f, v => v.deco),
})

/** The effects that mark `line` and bring it to the middle of the view; none for a line the text lacks. */
export function markLine(state: EditorState, line: number | null | undefined): StateEffect<unknown>[] {
  if (!line || line < 1) return [setMarkedLine.of(null)]
  if (line > state.doc.lines) return [setMarkedLine.of(line)]
  return [setMarkedLine.of(line), EditorView.scrollIntoView(state.doc.line(line).from, { y: 'center' })]
}
