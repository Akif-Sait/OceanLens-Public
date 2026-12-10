import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import cesium from 'vite-plugin-cesium'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), (cesium as any)()],
  server: {
    proxy: {
      '/api/v1': 'http://127.0.0.1:8000',
    },
    watch: {
      ignored: ['**/data/**', '**/qa-*.png'],
    },
  },
})
