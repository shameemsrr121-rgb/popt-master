import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * jsPDF optionally dynamic-imports html2canvas, dompurify, and canvg solely for
 * doc.html() / SVG helpers, which POPT never calls (we draw cards + JPEG directly).
 * Stubbing these optional plugins cuts ~384 KB from web/dist and Capacitor APK assets.
 */
function stripUnusedJsPdfPlugins(): Plugin {
  const unused = new Set(['html2canvas', 'dompurify', 'canvg']);
  return {
    name: 'strip-unused-jspdf-plugins',
    enforce: 'pre',
    resolveId(id) {
      if (unused.has(id)) {
        return `\0stub:${id}`;
      }
      return null;
    },
    load(id) {
      if (id.startsWith('\0stub:')) {
        return 'export default {}; export const Canvg = {};';
      }
      return null;
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stripUnusedJsPdfPlugins()],
  server: {
    port: 3000,
    open: false,
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    modulePreload: {
      // Do not preload heavy PDF/export or Excel import chunks at initial app startup
      resolveDependencies: (_filename, deps) =>
        deps.filter((dep) => !dep.includes('pdf-vendor') && !dep.includes('excelImport')),
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (
            norm.includes('/node_modules/react/') ||
            norm.includes('/node_modules/react-dom/') ||
            norm.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (norm.includes('/node_modules/@supabase/')) {
            return 'supabase-vendor';
          }
          if (norm.includes('/node_modules/@capacitor/core/')) {
            return 'capacitor-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
