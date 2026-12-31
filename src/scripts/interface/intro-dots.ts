import { type DotsMessage, IntroDots } from './intro-dots-core';

// Imported by a script of its own in index.astro, ahead of the site's, so its worker is ready before three.js loads.
/** Whether the intro plays: index.astro takes the attribute off when it shouldn't. Without it, this does nothing. */
const plays = document.body.hasAttribute('data-intro');
const canvas = plays ? (document.getElementById('intro-dots') as HTMLCanvasElement | null) : null;
let worker: Worker | null = null;
let onReadyToOpen: ((startRise: number) => void) | null = null;
const handleReadyToOpen = (startRise: number) => onReadyToOpen?.(startRise);

const connect = (): ((message: DotsMessage) => void) => {
	if (!canvas) return () => {};
	if (typeof Worker === 'function' && 'transferControlToOffscreen' in canvas) {
		const started = new Worker(new URL('./intro-dots.worker.ts', import.meta.url), { type: 'module' });
		worker = started;
		started.onmessage = ({ data }: MessageEvent<number>) => handleReadyToOpen(data);
		const offscreen = canvas.transferControlToOffscreen();
		started.postMessage({ type: 'canvas', canvas: offscreen }, [offscreen]);
		return (message) => started.postMessage(message);
	}
	const dots = new IntroDots(canvas, () => document.createElement('canvas'), requestAnimationFrame.bind(window), handleReadyToOpen);
	return (message) => dots.handle(message);
};
const post = connect();

const sendSize = () =>
	post({ type: 'size', width: innerWidth, height: innerHeight, pixelRatio: Math.min(devicePixelRatio || 1, 2) });
sendSize();
window.addEventListener('resize', sendSize);

/** The intro's dot-matrix picture, over the site's canvas (see intro-dots-core.ts). */
export const introDots = {
	plays,
	createdAt: performance.now(),
	post,
	/**
	 * Once the spiral has faded in, or at once when the worker can't run, so the site is never left covered.
	 * Given how far above its own place the camera started: below it, so negative.
	 */
	onReadyToOpen(callback: (startRise: number) => void) {
		onReadyToOpen = callback;
		if (worker) worker.onerror = () => callback(0);
	},
	/** Once it has been seen, so it isn't played again in this tab, or in a new one for a few minutes (see index.astro). */
	markPlayed() {
		try {
			sessionStorage.setItem('intro-played', 'true');
			localStorage.setItem('intro-seen-at', String(Date.now()));
		} catch {
			// Storage is blocked: it plays every time.
		}
	},
	remove() {
		window.removeEventListener('resize', sendSize);
		worker?.terminate();
		canvas?.remove();
	},
};
