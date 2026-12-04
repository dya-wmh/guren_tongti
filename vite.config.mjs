import { defineConfig } from 'vite';
import { createApi } from './server/api.mjs';

export default defineConfig({
  // Keep font files on the site origin so they satisfy the production CSP.
  build: { assetsInlineLimit: 0 },
  plugins: [{
    name: 'guren-local-api',
    configureServer(server) {
      const api = createApi({ allowDemo: true });
      server.middlewares.use(api);
      server.httpServer?.once('close', () => api.close?.());
    },
  }],
});
