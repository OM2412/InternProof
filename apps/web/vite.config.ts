import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { extensionDownload } from './extension-download.mjs'
import { offlineBuild } from './offline-build.mjs'
import { routes } from './src/app/routes'

export default defineConfig({
  plugins: [react(), extensionDownload(), offlineBuild([routes.home.path, routes.reviews.path, routes.extension.path, routes.terms.path])],
  // The canonical analyzer and browser-safe v1 contracts are the only sibling source exports.
  server: { fs: { allow: ['.', '../../src/analyze-opportunity.ts', '../contracts'] } },
})
