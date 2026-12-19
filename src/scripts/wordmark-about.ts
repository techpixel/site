// The corner wordmark's about card (Figma lLPGIMZ7pCCwwsWLF4vL7p 207:177 -> 207:192). Pointing at the name, or at the
// coil anywhere in the corner's trigger area (207:177) where the coil has nothing to hover, or tabbing onto the name,
// grows the black card out from behind it. The coil comes first: the trigger area takes no pointer of its own, and
// over a sticker, card, stripe or anything else the coil reacts to, the card stays shut. Once open it stays while the
// pointer is in the trigger area, folding back shortly after it leaves (or on Escape / focus moving out). onOpen runs each
// time it goes from closed to open (the letter sweep).
const CLOSE_DELAY_MS = 160;
// The card's grow/shrink (index.astro's .site-wordmark-panel transition).
const SHRINK_MS = 420;
// 36px buffer around the ~194 x 38 corner wordmark (Figma 280:10146, flush at top: 0, left: 0).
const TRIGGER = { width: 230, height: 74 } as const;
// The open card: its 510 x 198 fill plus the 1px white border outside it on the right and bottom.
const CARD = { width: 511, height: 199 } as const;
// Designed against the 1498x895 Figma frame (166:2253); scale down proportionally on smaller screens.
const DESIGN_VIEWPORT = { width: 1498, height: 895 } as const;
const MIN_SCALE = 0.6;

const computeScale = () => {
	const raw = Math.min(window.innerWidth / DESIGN_VIEWPORT.width, window.innerHeight / DESIGN_VIEWPORT.height);
	const clamped = Math.min(1, Math.max(MIN_SCALE, raw));
	return Math.min(clamped, window.innerWidth / CARD.width);
};

const within = (x: number, y: number, box: { width: number; height: number }, scale: number) =>
	x >= 0 && y >= 0 && x < box.width * scale && y < box.height * scale;

export interface WordmarkAbout {
	/** Where the coil's own hover landed this frame, and whether it found something there to react to. */
	coilHover(x: number, y: number, coilBusy: boolean): void;
	close(): void;
	dispose(): void;
}

export function initWordmarkAbout(corner: HTMLElement, link: HTMLElement, onOpen?: () => void): WordmarkAbout {
	const hover = matchMedia('(hover: hover)').matches;
	let closeTimer = 0;
	let settleTimer = 0;
	let scale = 1;

	const syncScale = () => {
		scale = computeScale();
		corner.style.setProperty('--wordmark-scale', String(scale));
	};
	syncScale();

	const isOpen = () => corner.dataset.open === 'true';
	const stayOpen = () => {
		window.clearTimeout(closeTimer);
		closeTimer = 0;
	};
	const setOpen = (open: boolean) => {
		stayOpen();
		// Only once the wordmark itself has faded in (and isn't hidden in the footer scene or behind All Projects).
		const next = open && link.dataset.visible === 'true' && !document.body.hasAttribute('data-footer-wave');
		if (next && !isOpen()) onOpen?.();
		corner.dataset.open = String(next);
		// data-active spans the shrink too, so the footer wave's colour flip waits until the card is fully away.
		window.clearTimeout(settleTimer);
		if (next) corner.dataset.active = 'true';
		else settleTimer = window.setTimeout(() => (corner.dataset.active = 'false'), SHRINK_MS);
	};
	const closeSoon = () => {
		if (!isOpen() || closeTimer) return;
		// A click leaves focus on the link; only keyboard focus (focus-visible) holds the card open.
		if (corner.querySelector(':focus-visible')) return;
		closeTimer = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
	};

	// Straight onto the name (or into the trigger area of the open card) opens it.
	const onEnter = (e: PointerEvent) => {
		if (within(e.clientX, e.clientY, TRIGGER, scale)) setOpen(true);
	};
	// Leaving uses the same trigger area as entering, by geometry, since the card is still growing as it opens.
	const onMove = (e: PointerEvent) => {
		if (!isOpen()) return;
		if (within(e.clientX, e.clientY, TRIGGER, scale)) stayOpen();
		else closeSoon();
	};
	const onPageLeave = () => closeSoon();
	const onFocusIn = () => setOpen(true);
	const onFocusOut = (e: FocusEvent) => {
		if (e.relatedTarget instanceof Node && corner.contains(e.relatedTarget)) return;
		if (!corner.matches(':hover')) closeSoon();
	};
	const onKey = (e: KeyboardEvent) => {
		if (e.key !== 'Escape' || !isOpen()) return;
		setOpen(false);
		if (corner.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
	};

	if (hover) {
		corner.addEventListener('pointerenter', onEnter);
		window.addEventListener('pointermove', onMove, { passive: true });
		document.documentElement.addEventListener('pointerleave', onPageLeave);
	}
	corner.addEventListener('focusin', onFocusIn);
	corner.addEventListener('focusout', onFocusOut);
	window.addEventListener('keydown', onKey);
	window.addEventListener('resize', syncScale, { passive: true });

	return {
		coilHover(x, y, coilBusy) {
			if (!hover || isOpen() || coilBusy || document.body.hasAttribute('data-footer-wave')) return;
			if (within(x, y, TRIGGER, scale)) setOpen(true);
		},
		close() {
			setOpen(false);
		},
		dispose() {
			stayOpen();
			window.clearTimeout(settleTimer);
			corner.dataset.active = 'false';
			corner.removeEventListener('pointerenter', onEnter);
			window.removeEventListener('pointermove', onMove);
			document.documentElement.removeEventListener('pointerleave', onPageLeave);
			corner.removeEventListener('focusin', onFocusIn);
			corner.removeEventListener('focusout', onFocusOut);
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('resize', syncScale);
			corner.style.removeProperty('--wordmark-scale');
			corner.dataset.open = 'false';
		},
	};
}
