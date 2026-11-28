import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev`   -> http://localhost:5173, API calls proxied to the Spring Boot backend on :8080
// `npm run build` -> compiled straight into the backend jar's static resources (single deployable)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080' },
  },
  build: {
    outDir: '../backend/src/main/resources/static',
    emptyOutDir: true,
  },
})
