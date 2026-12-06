import { defineConfig } from 'astro/config';
import { dialkit } from 'dialkit/vite';

export default defineConfig({
	vite: {
		plugins: [dialkit()],
	},
});
