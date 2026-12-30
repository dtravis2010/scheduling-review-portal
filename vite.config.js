/* global process */
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `npm run dev:sandbox` (VITE_SANDBOX=1) swaps Firebase for an in-browser
// stand-in (sandbox/), so the live-mode screens run on this computer without
// ever reaching the real database. It only applies to the dev server: a
// production build refuses to run with it set.
const sandbox = process.env.VITE_SANDBOX === '1'
const here = (p) => fileURLToPath(new URL(p, import.meta.url))

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  if (sandbox && command === 'build') {
    throw new Error('VITE_SANDBOX=1 is for the dev server only. Unset it to build.')
  }
  return {
    plugins: [react()],
    base: '/scheduling-review-portal/',
    resolve: sandbox
      ? {
          alias: [
            { find: /^firebase\/firestore$/, replacement: here('./sandbox/firestore.js') },
            { find: /^firebase\/app$/, replacement: here('./sandbox/app.js') },
          ],
        }
      : undefined,
    // Keep the real SDK out of the dev server's dependency pre-bundle so the
    // aliases above are the only Firestore the page can load.
    optimizeDeps: sandbox ? { exclude: ['firebase', 'firebase/app', 'firebase/firestore'] } : undefined,
  }
})
