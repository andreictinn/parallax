import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Bridges root `../data/editions/` directly into `/data/editions/` during
 * both local development (`vite dev`) and static production builds (`vite build`),
 * preserving `data/` at the repository root as the Single Source of Truth.
 */
function repoEditionsDataPlugin(): Plugin {
  const repoEditionsDir = path.resolve(__dirname, '../data/editions');

  return {
    name: 'parallax-repo-editions-data',
    configureServer(server) {
      server.middlewares.use('/data/editions', (req, res, next) => {
        const cleanUrl = (req.url ?? '/').split('?')[0] ?? '/';
        const requestedFile = path.basename(cleanUrl);
        if (!requestedFile.endsWith('.json')) {
          next();
          return;
        }
        const fullPath = path.join(repoEditionsDir, requestedFile);
        if (!fs.existsSync(fullPath)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Edition not found' }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(fs.readFileSync(fullPath, 'utf-8'));
      });
    },
    closeBundle() {
      if (!fs.existsSync(repoEditionsDir)) return;
      const outDir = path.resolve(__dirname, 'dist/data/editions');
      fs.mkdirSync(outDir, { recursive: true });
      for (const entry of fs.readdirSync(repoEditionsDir)) {
        if (entry.endsWith('.json')) {
          fs.copyFileSync(
            path.join(repoEditionsDir, entry),
            path.join(outDir, entry),
          );
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), repoEditionsDataPlugin()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
