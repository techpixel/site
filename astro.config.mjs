import { defineConfig } from 'astro/config';
import meta from './src/meta.json' with { type: 'json' };

export default defineConfig({
	site: meta.site.url,
});
