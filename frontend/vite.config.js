import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev`   -> http://localhost:5173, API calls proxied to the Spring Boot backend on :8080
//                    (another backend: set API_TARGET, e.g. API_TARGET=http://localhost:8090 for the Docker app)
// `npm run build` -> compiled straight into the backend jar's static resources (single deployable)
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': process.env.API_TARGET || 'http://localhost:8080' },
  },
  // the sticker cut-out runs in a module worker (src/lib/cutout.worker.js)
  worker: { format: 'es' },
  build: {
    outDir: '../backend/src/main/resources/static',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // libraries change rarely: in their own file, browsers keep them across app updates
        // the icons too: one shared file instead of copies spread over every page
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|@remix-run)[\\/]/.test(id)) return 'vendor'
          if (id.includes('lucide-react')) return 'icons'
          return undefined
        },
      },
    },
  },
})
