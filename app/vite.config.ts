import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// base './' so the build works on GitHub Pages under /<repo>/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Qazyna — money envelopes',
        short_name: 'Qazyna',
        description: 'Envelopes, class fund and spending tracker',
        theme_color: '#0F1433',
        background_color: '#0F1433',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Add expense', short_name: 'Add', url: './#/add' },
          { name: 'Open Inbox', short_name: 'Inbox', url: './#/inbox' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,mjs,css,html,svg,woff2}'], maximumFileSizeToCacheInBytes: 3_000_000 },
    }),
  ],
})
