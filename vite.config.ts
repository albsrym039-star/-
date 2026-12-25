import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const base = process.env.GITHUB_PAGES === 'true' ? '/-/' : '/';

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        useCredentials: true,
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'sw-sync.js',
        ],
        manifest: {
          id: base,
          name: 'دفتر الديون الذكي',
          short_name: 'دفتر الديون',
          description:
            'تطبيق متكامل لإدارة الديون والحسابات والعملاء والموردين مع كشوفات حساب وتذكيرات واتساب وحماية بالبصمة ومزامنة سحابية.',
          lang: 'ar',
          dir: 'rtl',
          start_url: base,
          scope: base,
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'portrait',
          categories: ['finance', 'business', 'productivity'],
          prefer_related_applications: false,
          background_color: '#07111c',
          theme_color: '#07111c',
          icons: [
            {
              src: `${base}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'الحسابات والعملاء',
              short_name: 'الحسابات',
              description: 'فتح قائمة العملاء والموردين',
              url: `${base}?page=contacts`,
              icons: [{src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'سجل العمليات',
              short_name: 'العمليات',
              description: 'عرض جميع عمليات الديون والتسديدات',
              url: `${base}?page=transactions`,
              icons: [{src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}],
            },
            {
              name: 'التقارير والتحليلات',
              short_name: 'التقارير',
              description: 'مراجعة الملخص المالي والتقارير',
              url: `${base}?page=reports`,
              icons: [{src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png'}],
            },
          ],
        },
        workbox: {
          importScripts: [`${base}sw-sync.js`],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,webp,woff,woff2,webmanifest}'],
          globIgnores: ['**/smart-debt-ledger-full-source.*', '**/assets/aistudio/**'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: `${base}index.html`,
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/sw\.js$/,
            /^\/sw-sync\.js$/,
            /^\/install\.html$/,
            /^\/privacy\.html$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      // Keeps manifest linked in AI Studio preview when VitePWA devOptions is off due to DISABLE_HMR.
      ...(process.env.DISABLE_HMR === 'true'
        ? [
            {
              name: 'dev-manifest-link-without-hmr',
              apply: 'serve' as const,
              transformIndexHtml(html: string): string {
                if (html.includes('rel="manifest"')) return html;
                return html.replace(
                  '</head>',
                  `    <link rel="manifest" href="${base}manifest.webmanifest" crossorigin="use-credentials" />\n  </head>`,
                );
              },
            },
          ]
        : []),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'firebase', '@firebase/app'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
