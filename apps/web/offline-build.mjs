import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const publicFiles = [
  'mark.svg', 'app.webmanifest', 'app-192.png', 'app-512.png',
  'images/hero.webp', 'images/hero-960.webp', 'images/founder.webp',
]
const mime = {
  '.html': ['text/html'], '.js': ['text/javascript', 'application/javascript'], '.css': ['text/css'],
  '.woff2': ['font/woff2', 'application/font-woff2', 'application/octet-stream'],
  '.svg': ['image/svg+xml'], '.png': ['image/png'], '.webp': ['image/webp'],
  '.webmanifest': ['application/manifest+json', 'application/json'],
}

export function offlineBuild(pages) {
  return {
    name: 'internproof-public-offline',
    apply: 'build',
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const critical = new Set(['index.html'])
        function includeEntry(fileName) {
          if (critical.has(fileName)) return
          const file = bundle[fileName]
          if (!file) throw new Error(`Missing offline build output: ${fileName}`)
          critical.add(fileName)
          if (file.type === 'chunk') {
            for (const item of file.imports) includeEntry(item)
            for (const item of file.viteMetadata?.importedCss ?? []) includeEntry(item)
            for (const item of file.viteMetadata?.importedAssets ?? []) includeEntry(item)
          }
        }
        for (const file of Object.values(bundle)) if (file.type === 'chunk' && file.isEntry) includeEntry(file.fileName)
        if (!bundle['index.html'] || critical.size === 1) throw new Error('Missing offline shell entry')

        const worker = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8')
        const hash = createHash('sha256').update(worker).update(JSON.stringify(pages))
        const assets = []
        for (const name of [...critical, ...publicFiles].sort()) {
          const types = mime[extname(name)]
          if (!types) throw new Error(`Unsupported precache output type: ${name}`)
          const output = bundle[name]
          const bytes = output ? (output.type === 'chunk' ? output.code : output.source) : await readFile(new URL(`./public/${name}`, import.meta.url))
          hash.update(name).update(types.join(',')).update(bytes)
          assets.push([`/${name}`, types])
        }
        const config = { version: hash.digest('hex').slice(0, 24), pages, assets }
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const OFFLINE = ${JSON.stringify(config)};\n${worker}` })
      },
    },
  }
}
