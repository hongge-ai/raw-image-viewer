import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// npm runs this from the webview folder, so the default root is right and the
// bundle lands next to the extension's compiled output.
export default defineConfig({
  plugins: [react()],
  // The extension host loads index.html from dist/webview and injects a <base>,
  // so every emitted URL has to stay relative.
  base: './',
  build: {
    outDir: '../dist/webview',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: { port: 3000 },
  test: {
    // The e2e folder holds Playwright specs, which only run under Playwright.
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
