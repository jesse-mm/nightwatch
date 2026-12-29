// The Cloudflare Worker that serves the site: only the files in dist/, no code
// of our own. `npm run deploy` uploads them (docs/DEPLOY.md, "On Cloudflare").
// The custom domain is set in the Cloudflare dashboard.
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'nightwatch',
    compatibilityDate: '2026-10-01',
    observability: { enabled: true },
  },
});
