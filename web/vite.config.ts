import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // In development the API runs separately on :3000. In Kubernetes the ingress
    // sends /api to the API, so the browser always talks to one origin.
    proxy: { '/api': 'http://localhost:3000' },
  },
})
