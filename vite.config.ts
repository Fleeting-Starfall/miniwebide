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
    // 把 Monaco（~3MB 的编辑器内核）拆成独立 chunk：首屏主块变小、浏览器可并行加载并单独缓存。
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
      // 开发期把 /api 转发到本地 Go 后端，避免跨域
      '/api': {
        target: 'http://localhost:5678',
        changeOrigin: true,
        // 让 SSE（集成终端 /api/term）实时流式，不被代理缓冲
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
