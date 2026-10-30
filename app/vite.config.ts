import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The SPA is served under /app (the static landing page lives at "/").
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/app/',
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
})
