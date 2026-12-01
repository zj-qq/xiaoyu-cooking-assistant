import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'public',
  base: './',
  publicDir: '../pwa-static',
  build: {
    outDir: '../dist',
    emptyOutDir: true
  },
  plugins: [{
    name: 'copy-service-worker-to-site-root',
    closeBundle() {
      const outputDir = resolve('dist');
      const assetsDir = resolve(outputDir, 'assets');
      mkdirSync(outputDir, { recursive: true });
      const appAssets = readdirSync(assetsDir).filter(file => /\.(js|css)$/.test(file)).map(file => `assets/${file}`);
      const appFiles = ['index.html', 'manifest.webmanifest', ...appAssets];
      const worker = readFileSync(resolve('public/service-worker.js'), 'utf8')
        .replace('const APP_FILES = [];', `const APP_FILES = ${JSON.stringify(appFiles)};`);
      writeFileSync(resolve(outputDir, 'service-worker.js'), worker);
    }
  }]
});
