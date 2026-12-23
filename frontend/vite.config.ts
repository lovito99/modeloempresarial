import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  // frontend/.env: dev settings only. Without the VITE_ prefix nothing here reaches the browser.
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.BACKEND_URL || 'http://127.0.0.1:3000'
  return {
    plugins: [vue()],
    server: {
      port: Number(env.DEV_PORT) || 5173,
      strictPort: true,
      proxy: {
        '/api': backend,
        '/ws': { target: backend.replace(/^http/, 'ws'), ws: true },
      },
    },
  }
})
