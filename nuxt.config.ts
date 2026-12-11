// Omnod: a loopback-only Nuxt app that drives Claude Code from the phone.
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  css: ['~/assets/omnod.css'],
  devServer: { host: '127.0.0.1', port: 4917 },
  nitro: {
    experimental: { websocket: true },
    routeRules: {
      '/sw.js': { headers: { 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' } },
      '/manifest.webmanifest': { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' } },
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Omnod',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover, interactive-widget=resizes-content' },
        { name: 'color-scheme', content: 'dark light' },
        { name: 'theme-color', content: '#1a1b26' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      ],
      link: [
        { id: 'theme', rel: 'stylesheet', href: '/theme.css' },
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icons/icon-192.png' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
      ],
    },
  },
})
