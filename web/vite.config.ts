import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite is used only as the bundler. Output file names keep Vite's default
// content hash (for example `assets/index-<hash>.js`), which the deployment
// relies on for long-lived caching. Only `VITE_*` variables are exposed to the
// bundle through `import.meta.env`; no custom `define` is set here.
// Optional local development proxy: set DEV_API_PROXY (for example to the deployed CloudFront URL)
// to forward /api requests from `npm run dev`. It has no VITE_ prefix, so it never reaches the bundle,
// and it does not affect `vite build`.
const devApiProxy = process.env.DEV_API_PROXY;

export default defineConfig({
  plugins: [react()],
  server: devApiProxy
    ? { proxy: { '/api': { target: devApiProxy, changeOrigin: true, secure: true } } }
    : undefined,
  build: {
    // Never inline assets as data: URIs, so the CSP img-src 'self' stays valid.
    assetsInlineLimit: 0,
  },
});
