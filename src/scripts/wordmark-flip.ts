// Pointing at the corner wordmark flips its letters over their horizontal axis, one after another from the left
// (index.astro's site-wordmark-flip keyframes). A flip always plays out, even if the pointer leaves partway.
export function initWordmarkFlip(link: HTMLElement): () => void {
	const lastLetter = link.querySelector('.site-wordmark-letter:last-child');
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

	const onEnter = (e: PointerEvent) => {
		if (e.pointerType === 'touch' || reducedMotion.matches) return;
		// Still flipping in: the hover flip would snap the letters upright first.
		if (lastLetter?.getAnimations().length) return;
		link.dataset.flipping = 'true';
	};
	const stop = () => {
		delete link.dataset.flipping;
	};
	// The letters run in order, so the last one landing ends the whole flip. A cancel means the corner was hidden mid-flip.
	const onEnd = (e: AnimationEvent) => {
		if (e.target === lastLetter) stop();
	};

	link.addEventListener('pointerenter', onEnter);
	link.addEventListener('animationend', onEnd);
	link.addEventListener('animationcancel', onEnd);

	return () => {
		link.removeEventListener('pointerenter', onEnter);
		link.removeEventListener('animationend', onEnd);
		link.removeEventListener('animationcancel', onEnd);
		stop();
	};
}
