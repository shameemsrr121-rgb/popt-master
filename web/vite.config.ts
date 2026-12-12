import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: false
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    modulePreload: {
      // Do not preload heavy PDF/canvas export chunks at initial app startup
      resolveDependencies: (_filename, deps) =>
        deps.filter(
          (dep) =>
            !dep.includes('pdf-vendor') &&
            !dep.includes('excelImport') &&
            !dep.includes('html2canvas') &&
            !dep.includes('purify') &&
            !dep.includes('index.es')
        )
    },
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'supabase-vendor': ['@supabase/supabase-js'],
          'capacitor-vendor': ['@capacitor/core'],
          'pdf-vendor': ['jspdf']
        }
      }
    }
  }
});
