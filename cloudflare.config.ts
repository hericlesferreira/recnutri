import { bindings, defineConfig, defineWorker } from 'cf/config'
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: defineWorker({
    name: 'recnutri',
    entrypoint,
    compatibilityDate: '2026-12-28',
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/v/*', '/media/*'],
    },
    env: {
      VIDEOS: bindings.r2({ name: 'recnutri-videos' }),
      UPLOAD_PASSWORD: bindings.secret(),
    },
  }),
})
