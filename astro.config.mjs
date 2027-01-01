// @ts-check
import { defineConfig } from 'astro/config'
import vue from '@astrojs/vue'
import tailwindcss from '@tailwindcss/vite'
import sitemap from '@astrojs/sitemap'
import keystatic from '@keystatic/astro'
import react from '@astrojs/react'

// https://astro.build/config
export default defineConfig({
  site: 'https://riefproject.my.id',
  integrations: [
    vue(),
    sitemap({
      filter: (page) => !/\/recap(\/|$)/.test(new URL(page).pathname),
    }),
    react(),
    process.env.NODE_ENV === 'production' ? null : keystatic(),
    {
      name: 'dev-tools',
      hooks: {
        'astro:config:setup': (
          /** @type {{ injectRoute: (route: { pattern: string, entrypoint: string }) => void, command: string }} */
          { injectRoute, command }
        ) => {
          if (command === 'dev') {
            injectRoute({
              pattern: '/cv-builder',
              entrypoint: './src/dev-tools/pages/cv-builder.astro',
            })
            injectRoute({
              pattern: '/cv-composer',
              entrypoint: './src/dev-tools/pages/cv-composer.astro',
            })
            injectRoute({
              pattern: '/api/save-cv-source',
              entrypoint: './src/dev-tools/pages/api/save-cv-source.ts',
            })
            injectRoute({
              pattern: '/api/upload-cv',
              entrypoint: './src/dev-tools/pages/api/upload-cv.ts',
            })
          }
        },
      },
    },
  ].filter(Boolean),
  output: 'static',
  compressHTML: true,
  build: {
    inlineStylesheets: 'always',
  },
  vite: {
    plugins: [
      tailwindcss(),
      {
        name: 'disable-react-refresh',
        enforce: 'post',
        config: () => ({ oxc: { jsx: { refresh: false } } }),
      },
    ],
    server: {
      watch: {
        ignored: ['**/src/data/cv/**'],
      },
    },
  },
})
