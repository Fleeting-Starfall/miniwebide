import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    include: ['monaco-editor'],
  },
  build: {
    // Monaco is now loaded lazily (dynamic import via src/monaco/loader.ts), so it is
    // emitted as an on-demand async chunk instead of being bundled into the initial page.
    // manualChunks still keeps all monaco-editor internals (incl. the TS language
    // service register module) in one chunk so the browser caches it as a single unit.
    // The warning limit is raised because the Monaco core (~4.3 MB) and the TypeScript
    // web worker (~6.9 MB) are large third-party assets by design; they are async
    // chunks / worker files and never part of the initial load.
    chunkSizeWarningLimit: 8000,
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('monaco-editor')) return 'monaco';
        },
      },
    },
  },
  server: {
    proxy: {
      // In dev, forward /api to the local Go backend to avoid CORS.
      '/api': {
        target: 'http://localhost:5678',
        changeOrigin: true,
        // Keep SSE (integrated terminal /api/term) streaming in real time; don't let the proxy buffer it.
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            proxyRes.headers['cache-control'] = 'no-cache, no-transform'
            proxyRes.headers['connection'] = 'keep-alive'
            proxyRes.headers['x-accel-buffering'] = 'no'
          })
        },
      },
    },
  },
})
