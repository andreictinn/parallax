import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Bridges root `../data/{editions,modules}/` directly into `/data/{editions,modules}/`
 * during both local development (`vite dev`) and static production builds (`vite build`),
 * preserving `data/` at the repository root as the Single Source of Truth.
 */
function repoStaticDataPlugin(): Plugin {
  const bridges = [
    {
      mountPath: '/data/editions',
      repoDir: path.resolve(__dirname, '../data/editions'),
      distSubdir: 'dist/data/editions',
      notFoundLabel: 'Edition not found',
    },
    {
      mountPath: '/data/modules',
      repoDir: path.resolve(__dirname, '../data/modules'),
      distSubdir: 'dist/data/modules',
      notFoundLabel: 'Module not found',
    },
  ] as const;

  return {
    name: 'parallax-repo-static-data',
    configureServer(server) {
      for (const bridge of bridges) {
        server.middlewares.use(bridge.mountPath, (req, res, next) => {
          const cleanUrl = (req.url ?? '/').split('?')[0] ?? '/';
          const requestedFile = path.basename(cleanUrl);
          if (!requestedFile.endsWith('.json')) {
            next();
            return;
          }
          const fullPath = path.join(bridge.repoDir, requestedFile);
          if (!fs.existsSync(fullPath)) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: bridge.notFoundLabel }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(fs.readFileSync(fullPath, 'utf-8'));
        });
      }
    },
    closeBundle() {
      for (const bridge of bridges) {
        if (!fs.existsSync(bridge.repoDir)) continue;
        const outDir = path.resolve(__dirname, bridge.distSubdir);
        fs.mkdirSync(outDir, { recursive: true });
        for (const entry of fs.readdirSync(bridge.repoDir)) {
          if (entry.endsWith('.json')) {
            fs.copyFileSync(
              path.join(bridge.repoDir, entry),
              path.join(outDir, entry),
            );
          }
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), repoStaticDataPlugin()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
