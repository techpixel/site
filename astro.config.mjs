import { defineConfig } from 'astro/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
	vite: { plugins: [svelte()] },
});
