import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development, calls to /api are proxied to the Express backend
// (backend/ in this repo) once it exists. In mock mode they are never made.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY || 'http://localhost:4000', changeOrigin: true },
    },
  },
});
