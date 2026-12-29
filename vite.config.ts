import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { scratchEnv } from './scripts/scratch/guard.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // `--mode scratch` stops here unless the database is on this computer. See docs/scratch-testing.md.
  const scratch = mode === 'scratch'
  if (scratch) scratchEnv(process.cwd())
  const port = scratch ? 5174 : 5173

  return {
    base: '/brs-inventory-web/',
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@components': fileURLToPath(new URL('./src/components', import.meta.url)),
        '@pages': fileURLToPath(new URL('./src/pages', import.meta.url)),
        '@lib': fileURLToPath(new URL('./src/lib', import.meta.url)),
        '@types': fileURLToPath(new URL('./src/types', import.meta.url)),
        '@store': fileURLToPath(new URL('./src/store', import.meta.url)),
        '@hooks': fileURLToPath(new URL('./src/hooks', import.meta.url)),
      },
    },
    optimizeDeps: {
      include: ['framer-motion'],
    },
    server: {
      host: scratch ? '127.0.0.1' : '0.0.0.0',
      port,
      strictPort: true,
      watch: {
        usePolling: true,
        interval: 100,
      },
      hmr: {
        clientPort: port,
      },
    },
  }
})
