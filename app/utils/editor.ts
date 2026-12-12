// The read-only CodeMirror setup shared by the diff (story 2.1) and the file view (story 3.1): the
// theme's syntax colours, a language by file extension, faintly shaded alternate lines, wrapping and
// line numbers as the reader set them in Settings (`codeViewOptions`), and updates applied as edits
// so the reader's place stays put.
import type { Extension } from '@codemirror/state'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, keymap, lineNumbers, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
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

/** The shade's rule: never on a diff's changed line or a search's hit line, whose own colours win. */
export const ZEBRA_RULE = '.cm-line.cm-zebra:not(.cm-changedLine):not(.cm-hit-line)'

const codeTheme = EditorView.theme({
  // The code text size (Settings' Code row, or a pinch on the code): `--code-scale` on the page root.
  // After it changes, call `requestMeasure()` so CodeMirror measures its lines again.
  '&': { color: 'var(--ink-primary)', backgroundColor: 'var(--surface-base)', height: '100%', fontSize: 'calc(0.875rem * var(--code-scale, 1))' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5' },
  '.cm-content': { padding: '0 0 var(--s4)' },
  '.cm-line': { padding: '0 var(--s2)' },
  '.cm-gutters': { backgroundColor: 'var(--surface-sunken)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { color: 'var(--ink-secondary)', padding: '0 var(--s1) 0 var(--s2)' },
  // Alternate lines, faintly shaded so a long line can be followed; the diff's added lines and the
  // hit line keep their own colour.
  [ZEBRA_RULE]: { backgroundColor: codeTint('--ink-strong', 4) },
  // A text search's hit (story 3.2): the line marked in a neutral tint, with a bar so colour is not the only signal.
  '.cm-line.cm-hit-line': { backgroundColor: codeTint('--ink-strong', 12), boxShadow: 'inset 3px 0 0 var(--ink-secondary)' },
}, { dark: true })

const zebraLine = Decoration.line({ class: 'cm-zebra' })
function zebraDeco(view: EditorView): DecorationSet {
  const marks = []
  let last = -1
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos)
      // A wrapped line is one stripe; every second line of the file is shaded.
      if (line.number > last && line.number % 2 === 0) marks.push(zebraLine.range(line.from))
      last = line.number
      pos = line.to + 1
    }
  }
  return Decoration.set(marks)
}

/** Every second line, faintly shaded (always on, no setting). */
export const zebraLines = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = zebraDeco(view) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged) this.decorations = zebraDeco(u.view) }
}, { decorations: v => v.decorations })

/** The reader's Settings for code (useCodeView): wrapped lines or sideways scrolling, line numbers or none. */
export interface CodeViewOptions { wrap: boolean, numbers: boolean }

// Wrapped: no sideways scrolling on the phone (E03-REQ-02). Unwrapped: only the code area scrolls sideways.
const wrapOn = [EditorView.lineWrapping, EditorView.theme({ '.cm-scroller': { overflowX: 'hidden' } })]
const wrapOff = EditorView.theme({ '.cm-scroller': { overflowX: 'auto' } })

/** The extensions for the reader's options; put them in a Compartment and reconfigure on change, so the place stays. */
export function codeViewOptions(o: CodeViewOptions): Extension[] {
  return [o.wrap ? wrapOn : wrapOff, o.numbers ? lineNumbers() : []]
}

/** Read only: no caret, no keyboard (scrolling never opens it). */
export const readOnlyMode: Extension = [EditorState.readOnly.of(true), EditorView.editable.of(false)]

/**
 * Editable (story 3.3, the file view's ✎). Put it and
 * `readOnlyMode` in one Compartment and reconfigure, so the place and the text stay.
 */
export const editMode: Extension = [EditorState.readOnly.of(false), EditorView.editable.of(true)]

/**
 * Undo history and the basic keys, kept outside the mode's Compartment so undo survives stopping
 * and starting to edit (the commands do nothing while read-only). Text Omnod puts in itself is
 * dispatched with `Transaction.addToHistory.of(false)`, so undo never takes it back.
 */
export const editHistory: Extension = [history(), keymap.of([...defaultKeymap, ...historyKeymap])]

/** The themed code view with shaded alternate lines, without a mode (`readOnlyMode` or `editMode`). */
export function codeView(label: string): Extension[] {
  return [
    EditorView.contentAttributes.of({ 'aria-label': label }),
    syntaxHighlighting(codeHighlight),
    codeTheme,
    zebraLines,
  ]
}

/** A read-only, themed code view with shaded alternate lines; `label` is its accessible name. Add the language
 * with `codeLanguage` and the reader's options with `codeViewOptions`. */
export function readOnlyCode(label: string): Extension[] {
  return [readOnlyMode, ...codeView(label)]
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

/**
 * Line `line` (1-based) of text `a`, found in text `b`: the same line after the edits between them.
 * A line that is gone or rewritten lands where its change now sits (the nearest surviving line).
 * Used when a then-diff's line opens today's file (double tap, 2026-12-12).
 */
export function mapLine(a: string, b: string, line: number): number {
  if (a === b) return line
  let pos = 0
  for (let n = 1; n < line; n++) {
    const nl = a.indexOf('\n', pos)
    if (nl < 0) break
    pos = nl + 1
  }
  const lineOf = (at: number) => {
    const to = Math.max(0, Math.min(at, b.length))
    let n = 1
    for (let k = b.indexOf('\n'); k !== -1 && k < to; k = b.indexOf('\n', k + 1)) n++
    return n
  }
  let delta = 0
  for (const c of diffTexts(a, b, { timeout: 200 })) {
    // Wholly before the line's start (an insertion right at it pushes the line down too).
    if (c.toA <= pos) {
      delta += (c.toB - c.fromB) - (c.toA - c.fromA)
      continue
    }
    // The line's start was removed or rewritten: where that change now sits.
    if (c.fromA <= pos) return lineOf(c.fromB)
    break
  }
  return lineOf(pos + delta)
}
