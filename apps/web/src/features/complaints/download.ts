export function downloadPrivateFile(name: string, text: string, type: 'text/plain' | 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = name; anchor.rel = 'noopener noreferrer'
  document.body.append(anchor)
  try { anchor.click() } finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url),1000) }
}
