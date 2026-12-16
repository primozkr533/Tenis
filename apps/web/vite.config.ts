import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { tvCssCompat } from './tv-css-compat';

// HTTPS=1 enables a self-signed certificate so phones on the LAN can use motion sensors in development.
const https = process.env.HTTPS === '1';
const api = process.env.API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss(), tvCssCompat(), ...(https ? [basicSsl()] : [])],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/socket.io': { target: api, ws: true, changeOrigin: true },
      '/api': { target: api, changeOrigin: true },
      '/healthz': { target: api, changeOrigin: true },
    },
  },
  build: {
    // Smart TV browsers lag behind: Tizen 5.5 and webOS 5 ship Chromium 69 / 68 engines.
    target: ['chrome68', 'safari13', 'firefox78'],
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined),
      },
    },
  },
});
