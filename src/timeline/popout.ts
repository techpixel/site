import { mount, unmount } from 'svelte';
import TimelinePanel from './TimelinePanel.svelte';
import type { Timeline } from './timeline.svelte';

/**
 * Move a timeline's panel into its own browser window. Both share this page's JavaScript, so the
 * popup is just another view of the same live state. The page's styles are copied over (and kept in
 * sync, so hot reloads still restyle it). Docking, closing the popup, or reloading the page puts the
 * panel back on the page.
 */
export function popOut(timeline: Timeline): boolean {
	const win = window.open('', `timeline-${timeline.name}`, 'popup,width=1280,height=560');
	if (!win) return false; // blocked
	const doc = win.document;
	// A window with this name may still hold an earlier copy
	doc.head.replaceChildren();
	doc.body.replaceChildren();
	doc.title = `${timeline.name} · timeline`;

	const base = doc.createElement('style');
	// !important: the page's own body styles (e.g. a centring grid) get copied over too
	base.textContent =
		'html, body { margin: 0 !important; height: 100% !important; background: #171717 !important; overflow: hidden !important; } ' +
		'body { display: block !important; }';
	doc.head.append(base);

	/** Mirror the page's stylesheets (Svelte's component CSS lives there) */
	const copies: Node[] = [];
	const syncStyles = () => {
		copies.splice(0).forEach((n) => n.parentNode?.removeChild(n));
		for (const el of document.querySelectorAll('style, link[rel="stylesheet"]')) {
			const copy = el.cloneNode(true);
			copies.push(copy);
			doc.head.append(copy);
		}
	};
	syncStyles();
	const observer = new MutationObserver(syncStyles);
	observer.observe(document.head, { childList: true, subtree: true, characterData: true });

	const target = doc.createElement('div');
	target.style.cssText = 'width: 100%; height: 100%;';
	doc.body.append(target);

	let app: ReturnType<typeof mount> | null = null;
	let poll = 0;
	/** Put the panel back on the page */
	const dock = () => {
		if (!app) return;
		const current = app;
		app = null;
		observer.disconnect();
		clearInterval(poll);
		window.removeEventListener('pagehide', closeWindow);
		window.removeEventListener('beforeunload', closeWindow);
		timeline.poppedOut = false;
		try {
			unmount(current);
		} catch {
			// Window may already be unloading
		}
	};
	const closeWindow = () => {
		try {
			win.close();
		} finally {
			dock();
		}
	};

	app = mount(TimelinePanel, { target, props: { timeline, windowed: true, ondock: closeWindow } });
	timeline.poppedOut = true;
	// The popup was closed with its own close button
	win.addEventListener('pagehide', dock);
	poll = window.setInterval(() => win.closed && dock(), 500);
	// This page is reloading: the popup would be left showing a dead copy
	window.addEventListener('pagehide', closeWindow);
	window.addEventListener('beforeunload', closeWindow);
	win.focus();
	return true;
}
