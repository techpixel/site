// The small pieces everything in Bloom is drawn with: elements, SwiftUI's springs, and scrolling by dragging.

type Child = Node | string | null | undefined | false;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & {
	style?: string;
	/** Attributes with no property of their own: data-*, aria-*. */
	attrs?: Record<string, string>;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> | null, ...children: Child[]): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	const { style, attrs, ...rest } = props ?? {};
	if (tag === 'button') (el as HTMLButtonElement).type = 'button';
	Object.assign(el, rest);
	if (style) el.style.cssText = style;
	for (const [name, value] of Object.entries(attrs ?? {})) el.setAttribute(name, value);
	el.append(...children.filter((c): c is Node | string => !!c));
	return el;
}
export const div = (className: string, ...children: Child[]) => h('div', { className }, ...children);
export const text = (className: string, content: string) => h('p', { className }, content);

/** An icon in the colour of the text around it. */
export function icon(name: keyof typeof ICONS, size: number, className = ''): HTMLElement {
	const { box, body } = ICONS[name];
	const el = h('span', { className: `bl-icon ${className}`, style: `width:${size}px;height:${size}px`, attrs: { 'aria-hidden': 'true' } });
	el.innerHTML = `<svg viewBox="0 0 ${box} ${box}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
	return el;
}
const solid = (d: string) => `<path d="${d}" fill="currentColor" fill-rule="evenodd" stroke="none"/>`;
const line = (d: string, width = 2) => `<path d="${d}" stroke-width="${width}"/>`;
const ICONS = {
	friends: { box: 24, body: line('M4.5 17H4a1 1 0 0 1-1-1 3 3 0 0 1 3-3h1m0-3.05A2.5 2.5 0 1 1 9 5.5M19.5 17h.5a1 1 0 0 0 1-1 3 3 0 0 0-3-3h-1m0-3.05a2.5 2.5 0 1 0-2-4.45m.5 13.5h-7a1 1 0 0 1-1-1 3 3 0 0 1 3-3h3a3 3 0 0 1 3 3 1 1 0 0 1-1 1Zm-1-9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z') },
	friendsFill: { box: 24, body: solid('M12 6a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm-1.5 8a4 4 0 0 0-4 4 2 2 0 0 0 2 2h7a2 2 0 0 0 2-2 4 4 0 0 0-4-4h-3Zm6.82-3.096a5.51 5.51 0 0 0-2.797-6.293 3.5 3.5 0 1 1 2.796 6.292ZM19.5 18h.5a2 2 0 0 0 2-2 4 4 0 0 0-4-4h-1.1a5.503 5.503 0 0 1-.471.762A5.998 5.998 0 0 1 19.5 18ZM4 7.5a3.5 3.5 0 0 1 5.477-2.889 5.5 5.5 0 0 0-2.796 6.293A3.501 3.501 0 0 1 4 7.5ZM7.1 12H6a4 4 0 0 0-4 4 2 2 0 0 0 2 2h.5a5.998 5.998 0 0 1 3.071-5.238A5.505 5.505 0 0 1 7.1 12Z') },
	home: { box: 24, body: line('m4 12 8-8 8 8M6 10.5V19a1 1 0 0 0 1 1h3v-3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v3h3a1 1 0 0 0 1-1v-8.5') },
	homeFill: { box: 24, body: solid('M11.293 3.293a1 1 0 0 1 1.414 0l6 6 2 2a1 1 0 0 1-1.414 1.414L19 12.414V19a2 2 0 0 1-2 2h-3a1 1 0 0 1-1-1v-3h-2v3a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2v-6.586l-.293.293a1 1 0 0 1-1.414-1.414l2-2 6-6Z') },
	recaps: { box: 24, body: line('M12 6.03v13m0-13c-2.819-.831-4.715-1.076-8.029-1.023A.99.99 0 0 0 3 6v11c0 .563.466 1.014 1.03 1.007 3.122-.043 5.018.212 7.97 1.023m0-13c2.819-.831 4.715-1.076 8.029-1.023A.99.99 0 0 1 21 6v11c0 .563-.466 1.014-1.03 1.007-3.122-.043-5.018.212-7.97 1.023') },
	recapsFill: { box: 24, body: solid('M11 4.717c-2.286-.58-4.16-.756-7.045-.71A1.99 1.99 0 0 0 2 6v11c0 1.133.934 2.022 2.044 2.007 2.759-.038 4.5.16 6.956.791V4.717Zm2 15.081c2.456-.631 4.198-.829 6.956-.791A2.013 2.013 0 0 0 22 16.999V6a1.99 1.99 0 0 0-1.955-1.993c-2.885-.046-4.76.13-7.045.71v15.081Z') },
	profile: { box: 24, body: line('M7 17v1a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1a3 3 0 0 0-3-3h-4a3 3 0 0 0-3 3Zm8-9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z') },
	profileFill: { box: 24, body: solid('M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-2 9a4 4 0 0 0-4 4v1a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1a4 4 0 0 0-4-4h-4Z') },
	search: { box: 24, body: line('M21 21L16.66 16.66M19 11C19 15.4183 15.4183 19 11 19C6.58172 19 3 15.4183 3 11C3 6.58172 6.58172 3 11 3C15.4183 3 19 6.58172 19 11Z') },
	share: { box: 19, body: line('M9.49975 1.58266V11.8751M6.3334 4.74958L9.49975 1.58266L12.6661 4.74958M3.16705 9.49996V15.8338C3.16705 16.2538 3.33385 16.6565 3.63075 16.9535C3.92766 17.2504 4.33034 17.4173 4.75023 17.4173H14.2493C14.6692 17.4173 15.0718 17.2504 15.3688 16.9535C15.6657 16.6565 15.8325 16.2538 15.8325 15.8338V9.49996', 2.375) },
	pin: { box: 20, body: line('M16.666 8.33328C16.666 12.4945 12.0506 16.8282 10.5008 18.1667C10.3564 18.2753 10.1806 18.334 10 18.334C9.81935 18.334 9.6436 18.2753 9.49922 18.1667C7.94937 16.8282 3.334 12.4945 3.334 8.33328C3.334 6.56501 4.03631 4.86916 5.28643 3.6188C6.53654 2.36844 8.23207 1.666 10 1.666C11.7679 1.666 13.4635 2.36844 14.7136 3.6188C15.9637 4.86916 16.666 6.56501 16.666 8.33328ZM12.4997 8.33328C12.4997 9.71412 11.3806 10.8335 10 10.8335C8.61943 10.8335 7.50025 9.71412 7.50025 8.33328C7.50025 6.95244 8.61943 5.83305 10 5.83305C11.3806 5.83305 12.4997 6.95244 12.4997 8.33328Z') },
	bell: { box: 20, body: line('M8.55563 17.5007C8.70192 17.754 8.91231 17.9644 9.16568 18.1107C9.41904 18.257 9.70644 18.334 9.99899 18.334C10.2915 18.334 10.5789 18.257 10.8323 18.1107C11.0857 17.9644 11.2961 17.754 11.4424 17.5007M2.71773 12.7719C2.60886 12.8913 2.53702 13.0397 2.51094 13.1991C2.48485 13.3585 2.50566 13.522 2.57081 13.6698C2.63597 13.8176 2.74268 13.9433 2.87795 14.0316C3.01322 14.1199 3.17122 14.1669 3.33274 14.1671H16.6664C16.8279 14.1671 16.9859 14.1202 17.1212 14.0321C17.2566 13.944 17.3634 13.8185 17.4288 13.6708C17.4941 13.5231 17.5151 13.3596 17.4892 13.2001C17.4634 13.0407 17.3917 12.8922 17.283 12.7728C16.1747 11.6302 14.9996 10.4159 14.9996 6.66642C14.9996 5.34023 14.4729 4.06835 13.5352 3.13059C12.5975 2.19283 11.3257 1.666 9.99955 1.666C8.67344 1.666 7.40164 2.19283 6.46394 3.13059C5.52624 4.06835 4.99944 5.34023 4.99944 6.66642C4.99944 10.4159 3.82359 11.6302 2.71773 12.7719Z') },
	clock: { box: 24, body: `<circle cx="12" cy="12" r="10" stroke-width="2.4"/>${line('M12 6v6l4 2', 2.4)}` },
	calendar: { box: 24, body: line('M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 2.4) },
	logOut: { box: 20, body: line('M13.3333 5.83333L17.5 10L13.3333 14.1667M17.5 10H7.5M7.5 17.5H4.16667C3.72464 17.5 3.30072 17.3244 2.98816 17.0118C2.67559 16.6993 2.5 16.2754 2.5 15.8333V4.16667C2.5 3.72464 2.67559 3.30072 2.98816 2.98816C3.30072 2.67559 3.72464 2.5 4.16667 2.5H7.5') },
	users: { box: 20, body: line('M13.3336 17.5V15.8333C13.3336 14.9493 12.9824 14.1014 12.3572 13.4763C11.732 12.8512 10.8841 12.5 10 12.5H4.9996C4.11547 12.5 3.26756 12.8512 2.64239 13.4763C2.01722 14.1014 1.666 14.9493 1.666 15.8333V17.5M13.3336 2.60661C14.0485 2.79192 14.6815 3.20933 15.1335 3.79333C15.5854 4.37733 15.8306 5.09485 15.8306 5.83327C15.8306 6.5717 15.5854 7.28922 15.1335 7.87322C14.6815 8.45722 14.0485 8.87463 13.3336 9.05994M18.334 17.4999V15.8332C18.3334 15.0947 18.0876 14.3772 17.6351 13.7935C17.1826 13.2098 16.549 12.7929 15.8338 12.6082M10.8334 5.83333C10.8334 7.67428 9.3409 9.16667 7.4998 9.16667C5.6587 9.16667 4.1662 7.67428 4.1662 5.83333C4.1662 3.99238 5.6587 2.5 7.4998 2.5C9.3409 2.5 10.8334 3.99238 10.8334 5.83333Z') },
	book: { box: 20, body: line('M10 5.83333V17.5M10 5.83333C10 4.94928 9.64878 4.10143 9.02361 3.47631C8.39844 2.85119 7.55053 2.5 6.6664 2.5H2.4994C2.27837 2.5 2.06639 2.5878 1.9101 2.74408C1.7538 2.90036 1.666 3.11232 1.666 3.33333V14.1667C1.666 14.3877 1.7538 14.5996 1.9101 14.7559C2.06639 14.9122 2.27837 15 2.4994 15H7.4998C8.16289 15 8.79883 15.2634 9.26771 15.7322C9.73659 16.2011 10 16.837 10 17.5M10 5.83333C10 4.94928 10.3512 4.10143 10.9764 3.47631C11.6016 2.85119 12.4495 2.5 13.3336 2.5H17.5006C17.7216 2.5 17.9336 2.5878 18.0899 2.74408C18.2462 2.90036 18.334 3.11232 18.334 3.33333V14.1667C18.334 14.3877 18.2462 14.5996 18.0899 14.7559C17.9336 14.9122 17.7216 15 17.5006 15H12.5002C11.8371 15 11.2012 15.2634 10.7323 15.7322C10.2634 16.2011 10 16.837 10 17.5') },
	pencil: { box: 16, body: line('M10 3.33333L12.6667 6M14.116 4.54133C14.4685 4.18895 14.6665 3.71098 14.6666 3.21257C14.6666 2.71416 14.4687 2.23614 14.1163 1.88367C13.7639 1.53119 13.286 1.33314 12.7876 1.33308C12.2892 1.33302 11.8111 1.53095 11.4587 1.88333L2.56133 10.7827C2.40655 10.937 2.29208 11.127 2.228 11.336L1.34733 14.2373C1.3301 14.295 1.3288 14.3562 1.34357 14.4146C1.35833 14.4729 1.38861 14.5262 1.4312 14.5687C1.47378 14.6112 1.52708 14.6414 1.58544 14.6561C1.6438 14.6707 1.70504 14.6693 1.76267 14.652L4.66467 13.772C4.87345 13.7085 5.06345 13.5947 5.218 13.4407L14.116 4.54133Z', 1) },
	check: { box: 24, body: line('M5 13l4.5 5L19 6', 2.6) },
	checkCircle: { box: 24, body: `<circle cx="12" cy="12" r="11" fill="currentColor" stroke="none"/><path d="M7 12.5l3.5 4L17 8" stroke="#eee5d8" stroke-width="2"/>` },
	chevronRight: { box: 24, body: line('M8.5 4l8 8-8 8', 2.6) },
	chevronLeft: { box: 24, body: line('M15.5 3l-9 9 9 9', 2.6) },
	chevronDown: { box: 24, body: line('M4 8.5l8 8 8-8', 2.8) },
	plus: { box: 24, body: line('M12 4v16M4 12h16', 2.4) },
	plusThin: { box: 24, body: line('M12 3v18M3 12h18', 1.3) },
	close: { box: 24, body: line('M5 5l14 14M19 5L5 19', 2.4) },
	arrowUp: { box: 24, body: line('M12 19V5M6 11l6-6 6 6', 2.6) },
	person: { box: 24, body: solid('M12 2.6a5 5 0 0 1 5 5.3c0 3-2.2 5.4-5 5.4S7 10.900 7 7.900a5 5 0 0 1 5-5.300ZM12 15c6 0 10.300 3.200 10.300 6.600 0 .600-.400.900-1 .900H2.700c-.600 0-1-.300-1-.900C1.700 18.200 6 15 12 15Z') },
	mark: { box: 317, body: `<path transform="translate(-.43 17.800)" fill="currentColor" stroke="none" d="M186.439 279.819C153.055 284.629 109.971 272.803 109.971 272.803C109.971 272.803 6.459 239.768.831 140.844C-4.797 41.92 50.261-7.457 116.53 2.060C143.141 5.882 160.66 26.241 160.66 26.241C160.66 26.241 174.664-6.541 231.657 1.790C303.783 12.334 327.214 94.207 313.872 158.097C301.076 219.377 248.401 270.893 186.439 279.819Z"/>` },
	shift: { box: 24, body: solid('M12 3 2.500 12.800H7V19.500a1.500 1.500 0 0 0 1.500 1.500h7a1.500 1.500 0 0 0 1.500-1.500v-6.700h4.500Z') },
	backspace: { box: 24, body: line('M8.500 5H20a1.500 1.500 0 0 1 1.500 1.500v11A1.500 1.500 0 0 1 20 19H8.500L2.500 12ZM11.500 9.500l5 5M16.500 9.500l-5 5', 1.5) },
	next: { box: 24, body: line('M9 5l6 7-6 7', 1.6) },
	mic: { box: 24, body: line('M12 2.500a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0v-6a3 3 0 0 1 3-3ZM5.500 10.500v1a6.500 6.500 0 0 0 13 0v-1M12 18v3.500M8.500 21.500h7', 1.5) },
	smile: { box: 24, body: `<circle cx="12" cy="12" r="10" stroke-width="1.500"/>${line('M7 13.500a5 5 0 0 0 10 0ZM8.700 8v1.500M15.300 8v1.500', 1.6)}` },
} as const;

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** SwiftUI's .spring(response:dampingFraction:) as a duration and a CSS easing. */
export function spring(response: number, damping: number) {
	const omega = (2 * Math.PI) / response;
	const damped = omega * Math.sqrt(Math.max(1e-6, 1 - damping * damping));
	const at = (t: number) =>
		1 - Math.exp(-damping * omega * t) * (Math.cos(damped * t) + ((damping * omega) / damped) * Math.sin(damped * t));
	const seconds = 6.5 / (damping * omega);
	const stops = Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : at((seconds * i) / 40)).toFixed(4));
	return { duration: seconds * 1000, easing: `linear(${stops.join(',')})` };
}

/** Plays keyframes, holding the last one until its styles are taken over; settles at once with reduced motion. */
export function play(el: Element, frames: Keyframe[] | PropertyIndexedKeyframes, options: KeyframeAnimationOptions): Promise<void> {
	if (reducedMotion()) options = { ...options, duration: 1, delay: 0 };
	const animation = el.animate(frames, { fill: 'both', ...options });
	return animation.finished.then(() => {
		// A removed element has nothing to hold on to.
		if (el.isConnected) animation.commitStyles();
		animation.cancel();
	}, () => {});
}

/** SwiftUI's staggered entrance: up 12px out of a blur. */
export function entrance(el: HTMLElement, order: number) {
	const frames = reducedMotion()
		? [{ opacity: 0 }, { opacity: 1 }]
		: [{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }];
	el.animate(frames, { duration: 550, delay: 60 + order * 120, easing: 'ease-out', fill: 'backwards' });
}

/** Changes what's in an element, easing its height to the new contents' and fading them in. */
export function morph(el: HTMLElement, change: () => void) {
	const before = el.offsetHeight;
	change();
	const after = el.offsetHeight;
	for (const child of el.children) child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
	if (before === after || reducedMotion()) return;
	const { duration, easing } = spring(0.55, 0.86);
	el.animate([{ height: `${before}px`, overflow: 'clip', overflowClipMargin: '20px' }, { height: `${after}px`, overflow: 'clip', overflowClipMargin: '20px' }], { duration, easing });
}

/** Client pixels per CSS pixel of an element: the phone is scaled to fit, and the page zooms on big windows. */
export const scaleOf = (el: HTMLElement) => el.getBoundingClientRect().width / Math.max(1, el.offsetWidth) || 1;

/**
 * Lets a mouse drag a scroller the way a finger does; touch scrolls natively. With `stops` it comes to rest on one, picked
 * from where it was let go and how fast.
 */
export function dragScroll(el: HTMLElement, axis: 'x' | 'y', stops?: () => number[]) {
	const key = axis === 'x' ? 'scrollLeft' : 'scrollTop';
	let frame = 0;
	const stop = () => cancelAnimationFrame(frame);

	const glide = (to: number, ms = 420) => {
		stop();
		const from = el[key];
		if (reducedMotion() || Math.abs(to - from) < 1) {
			el[key] = to;
			el.style.scrollSnapType = '';
			return;
		}
		el.style.scrollSnapType = 'none';
		const started = performance.now();
		const step = (now: number) => {
			const t = clamp((now - started) / ms, 0, 1);
			el[key] = lerp(from, to, 1 - (1 - t) ** 3);
			if (t < 1) frame = requestAnimationFrame(step);
			else el.style.scrollSnapType = '';
		};
		frame = requestAnimationFrame(step);
	};

	el.addEventListener('wheel', stop, { passive: true });
	el.addEventListener('pointerdown', (down) => {
		if (down.pointerType !== 'mouse' || down.button !== 0) return;
		if ((down.target as Element).closest('input, textarea')) return;
		stop();
		const scale = scaleOf(el);
		const at = (e: PointerEvent) => (axis === 'x' ? e.clientX : e.clientY) / scale;
		const across = (e: PointerEvent) => (axis === 'x' ? e.clientY : e.clientX) / scale;
		const from = el[key];
		let dragging = false;
		let last = { at: at(down), time: down.timeStamp };
		let velocity = 0;

		const move = (e: PointerEvent) => {
			const travel = at(e) - at(down);
			if (!dragging) {
				if (Math.abs(across(e) - across(down)) > 8 && Math.abs(across(e) - across(down)) > Math.abs(travel)) return end();
				// A scroller inside this one may have taken the drag.
				if (Math.abs(travel) < 6 || e.defaultPrevented) return;
				dragging = true;
				el.style.scrollSnapType = 'none';
			}
			e.preventDefault();
			const dt = e.timeStamp - last.time;
			if (dt > 0) velocity = lerp(velocity, (at(e) - last.at) / dt, 0.5);
			last = { at: at(e), time: e.timeStamp };
			el[key] = from - travel;
		};
		const end = (e?: PointerEvent) => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', end);
			window.removeEventListener('pointercancel', end);
			if (!dragging) return;
			swallowClick();
			if (e && e.timeStamp - last.time > 80) velocity = 0;
			const to = el[key] - velocity * 260;
			if (stops) {
				const all = stops();
				if (all.length) glide(all.reduce((best, s) => (Math.abs(s - to) < Math.abs(best - to) ? s : best)));
			} else if (Math.abs(velocity) > 0.05) glide(to, 700);
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', end);
		window.addEventListener('pointercancel', end);
	});
	return { glide };
}

/** Lifting the mouse after a drag isn't a click on whatever is under it. */
export function swallowClick() {
	const swallow = (e: Event) => {
		e.stopPropagation();
		e.preventDefault();
	};
	window.addEventListener('click', swallow, { capture: true, once: true });
	setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
}

/** Runs a function every frame while an element is on screen, at most `fps` times a second. Ends when it's removed. */
export function onFrames(el: HTMLElement, fps: number, draw: (seconds: number) => void) {
	let frame = 0;
	let last = -Infinity;
	let placed = false;
	const step = (now: number) => {
		if (el.isConnected) placed = true;
		else if (placed) return observer.disconnect();
		frame = requestAnimationFrame(step);
		if (now - last < 1000 / fps - 4) return;
		last = now;
		draw(now / 1000);
	};
	const observer = new IntersectionObserver(([entry]) => {
		cancelAnimationFrame(frame);
		if (!el.isConnected && placed) observer.disconnect();
		else if (entry.isIntersecting) {
			if (reducedMotion()) draw(0);
			else frame = requestAnimationFrame(step);
		}
	});
	observer.observe(el);
}

/** Asks for a picture from this device; it stays in the page. */
export function pickPhoto(use: (url: string) => void) {
	const input = h('input', { type: 'file', accept: 'image/*' });
	input.addEventListener('change', () => {
		const file = input.files?.[0];
		if (file) use(URL.createObjectURL(file));
	});
	input.click();
}
