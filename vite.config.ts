import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative asset paths, so the same build works at a domain root or in a sub-folder (e.g. GitHub Pages).
  base: './',
  plugins: [
    react(),
    // Installable, offline-capable web app. Every built file is precached by a service worker; when a
    // new version is deployed the game shows an "update ready" prompt instead of reloading mid-battle.
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: './',
        name: 'Pawn Again',
        short_name: 'Pawn Again',
        description: 'A chess roguelike: short battles against AI armies, gold from captures, abilities that bend the rules.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#160f1f',
        theme_color: '#221b30',
        categories: ['games', 'entertainment'],
        lang: 'en',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { host: true },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Generation-heavy tests take a few seconds here and longer on CI runners.
    testTimeout: 20_000,
  },
});
