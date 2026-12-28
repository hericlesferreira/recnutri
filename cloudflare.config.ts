import { bindings, defineConfig, defineWorker, exports as workerExports } from 'cf/config'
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
      VIDEOS: bindings.durableObject({ worker: 'recnutri', exportName: 'SharedVideo' }),
      PUBLISH_KEY_HASH: bindings.secret(),
    },
    exports: { SharedVideo: workerExports.durableObject({ storage: 'sqlite' }) },
  }),
})
