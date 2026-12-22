import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { storedZip } from './zip.mjs'

const base = new URL('../', import.meta.url)
const web = new URL('../web/', base)
const require = createRequire(new URL('package.json', web))
const { build } = await import(pathToFileURL(require.resolve('vite')).href)
const output = new URL('dist/unpacked/', base)
await rm(output, { recursive: true, force: true })
await mkdir(output, { recursive: true })
for (const name of ['popup', 'content', 'worker']) {
  await build({
    configFile: false,
    root: fileURLToPath(base),
    build: {
      target: 'chrome109',
      outDir: fileURLToPath(output),
      emptyOutDir: false,
      copyPublicDir: false,
      lib: { entry: fileURLToPath(new URL(`src/${name}.ts`, base)), formats: ['iife'], name: 'InternProof', fileName: () => `${name}.js` },
      // Prefix with a closure even if Rollup's production optimizations can inline all modules.
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  })
}
await Promise.all([
  copyFile(new URL('manifest.json', base), new URL('manifest.json', output)),
  copyFile(new URL('popup.html', base), new URL('popup.html', output)),
  copyFile(new URL('public/mark.svg', web), new URL('mark.svg', output)),
])
const [tokens, popupStyle] = await Promise.all([
  readFile(new URL('src/styles/tokens.css', web), 'utf8'),
  readFile(new URL('src/popup.css', base), 'utf8'),
])
await writeFile(new URL('popup.css', output), `${tokens}\n${popupStyle}`)
const entries = await Promise.all((await readdir(output)).sort().map(async (name) => [name, await readFile(new URL(name, output))]))
await writeFile(new URL('dist/internproof-chromium-preview.zip', base), storedZip(entries))
console.log('Extension packaged: dist/unpacked/ and dist/internproof-chromium-preview.zip')
