import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// During development the website calls /api/... and Vite forwards it to the backend.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from a phone on the same Wi-Fi
    // File-change events were sometimes missed on this Windows drive; polling always sees edits.
    watch: { usePolling: true, interval: 300 },
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
})
