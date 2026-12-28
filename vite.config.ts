import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    mode !== 'local-only' && cloudflare(),
  ],
  build: { outDir: mode === 'local-only' ? 'dist' : undefined },
}))
