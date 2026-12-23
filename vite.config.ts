import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import pkg from './package.json';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      // The pictures of the manual for the edition that is being built.
      '@manual': path.resolve(__dirname, './src-ui/assets/manual', process.env.VITE_APP_EDITION === 'free' ? 'free' : 'pro'),
      '@': path.resolve(__dirname, './src-ui'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:18890',
        changeOrigin: true,
      },
      '/overlay': { target: 'http://localhost:18890', changeOrigin: true },
      '/ws': {
        target: 'ws://localhost:18890',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
  },
});
