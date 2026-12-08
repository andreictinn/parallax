import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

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
  plugins: [
    react(),
    repoEditionsDataPlugin(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icons/icon.svg',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
      ],
      manifest: {
        name: 'Parallax — Daily Intelligence Briefing',
        short_name: 'Parallax',
        description:
          'Finite, offline-first daily microlearning intelligence briefing.',
        theme_color: '#FAF6F0',
        background_color: '#FAF6F0',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/data\/editions\/index\.json$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'parallax-edition-index-v1',
              networkTimeoutSeconds: 3,
              expiration: {
                maxEntries: 2,
                maxAgeSeconds: 14 * 24 * 60 * 60,
              },
            },
          },
          {
            urlPattern: /\/data\/editions\/\d{4}-\d{2}-\d{2}\.json$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'parallax-daily-editions-v1',
              expiration: {
                maxEntries: 14,
                maxAgeSeconds: 14 * 24 * 60 * 60,
              },
            },
          },
        ],
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
