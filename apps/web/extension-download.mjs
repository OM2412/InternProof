import { readFile } from 'node:fs/promises'

const archiveName = 'internproof-chromium-preview.zip'
const downloadPath = `downloads/${archiveName}`
const archive = new URL(`../extension/dist/${archiveName}`, import.meta.url)

export function extensionDownload() {
  return {
    name: 'internproof-extension-download',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split('?')[0] !== `${server.config.base}${downloadPath}` || !['GET', 'HEAD'].includes(request.method ?? '')) {
          next()
          return
        }
        try {
          const bytes = await readFile(archive)
          response.setHeader('Content-Type', 'application/zip')
          response.setHeader('Content-Disposition', `attachment; filename="${archiveName}"`)
          response.setHeader('Content-Length', bytes.length)
          response.end(request.method === 'HEAD' ? undefined : bytes)
        } catch (error) { next(error) }
      })
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: downloadPath, source: await readFile(archive) })
    },
  }
}
