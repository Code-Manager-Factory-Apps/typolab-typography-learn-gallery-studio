import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'typolab-source-entry',
    // The published index points to dist. Dev and build always start from source.
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        return context.path === '/index.html'
          ? readFileSync(new URL('./source.html', import.meta.url), 'utf8')
          : html;
      },
    },
  }],
});
