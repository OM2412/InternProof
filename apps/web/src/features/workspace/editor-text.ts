// Textareas expose LF-normalized text and selection offsets. Keep the original
// line endings separately so evidence indexes the text the browser received.
export function editorDisplay(source: string): string {
  return source.replace(/\r\n?/g, '\n')
}

function sourceOffset(source: string, displayOffset: number): number {
  let raw = 0
  for (let displayed = 0; displayed < displayOffset && raw < source.length; displayed++, raw++) {
    if (source[raw] === '\r' && source[raw + 1] === '\n') raw++
  }
  return raw
}

function joinEditorFragments(left: string, right: string): string {
  // Two distinct line breaks at an edit boundary must not collapse into one CRLF.
  return left.endsWith('\r') && right.startsWith('\n') ? `${left}\n${right}` : left + right
}

export function replaceEditorRange(source: string, start: number, end: number, inserted: string): string {
  const left = source.slice(0, sourceOffset(source, start))
  const right = source.slice(sourceOffset(source, end))
  return joinEditorFragments(joinEditorFragments(left, inserted), right)
}

export function applyEditorChange(source: string, changedDisplay: string): string {
  const previous = editorDisplay(source)
  let start = 0
  while (start < previous.length && start < changedDisplay.length && previous[start] === changedDisplay[start]) start++
  let end = previous.length
  let changedEnd = changedDisplay.length
  while (end > start && changedEnd > start && previous[end - 1] === changedDisplay[changedEnd - 1]) {
    end--
    changedEnd--
  }
  return replaceEditorRange(source, start, end, changedDisplay.slice(start, changedEnd))
}
