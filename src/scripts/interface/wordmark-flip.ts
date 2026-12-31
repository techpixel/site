import { TRICOLOR_CHEVRON } from '../dot-matrix';

const COLORS = TRICOLOR_CHEVRON.colors.map(
	({ x, y, z }) => `rgb(${[x, y, z].map((v) => Math.round(v * 255)).join(' ')})`,
);
const INK = '#000000';
const TURN: KeyframeAnimationOptions = { duration: 560, easing: 'cubic-bezier(0.3, 0.05, 0.15, 1)' };
/** The time between one letter starting to flip back and the next. */
const UNFLIP_STEP_MS = 35;
/** How far around the letters still counts as being on them, in the wordmark's own px. */
const LETTER_SLACK = 4;
/** How long the pointer has, once off the letters, to reach another before they flip back. */
const JUMP_MS = 300;

interface Letter {
	el: SVGElement;
	/** The color it shows, or is turning to. */
	color: string;
	/** The last color of the tricolor it was given. */
	lastColor: string;
	/** Where it ends, halfway into the gap after it, in the wordmark's own px. */
	end: number;
	/** Whether it should be in color: the pointer has been over it since coming onto the wordmark. */
	lit: boolean;
	waiting: boolean;
}

// Pointing at a letter of the corner wordmark flips it over its horizontal axis to a random color of the tricolor. The
// letters stay in color until the pointer has been off them for a moment, then flip back to black in the order they were flipped. A turn always plays out: a
// letter asked to change partway through one turns again once it lands.
export function initWordmarkFlip(link: HTMLElement): () => void {
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
	let disposed = false;

	const lettersEl = link.querySelector<HTMLElement>('.site-wordmark-letters');
	const letterEls = [...link.querySelectorAll<SVGSVGElement>('.site-wordmark-letter')];
	const letters: Letter[] = letterEls.map((el, i) => {
		const right = parseFloat(el.style.left) + el.width.baseVal.value;
		const next = letterEls[i + 1];
		return {
			el,
			color: INK,
			lastColor: INK,
			end: next ? (right + parseFloat(next.style.left)) / 2 : Infinity,
			lit: false,
			waiting: false,
		};
	});

	// Random, but never the color the letter had last time, so every flip shows a new one.
	const pickColor = (letter: Letter) => {
		const choices = COLORS.filter((color) => color !== letter.lastColor);
		return (letter.lastColor = choices[Math.floor(Math.random() * choices.length)]);
	};

	const settle = (i: number) => {
		const letter = letters[i];
		if (disposed || letter.waiting || letter.lit === (letter.color !== INK)) return;

		// Still turning, or still flipping in when the page opens: go again once it lands.
		const running = letter.el.getAnimations()[0];
		if (running) {
			letter.waiting = true;
			const next = () => {
				letter.waiting = false;
				settle(i);
			};
			running.finished.then(next, next);
			return;
		}

		const from = letter.color;
		const to = letter.lit ? pickColor(letter) : INK;
		letter.color = to;
		letter.el.style.color = to;
		// The easing runs over the whole turn, so a quarter of the way through the keyframes is a quarter turn: the color
		// changes while the letter is edge-on.
		letter.el.animate(
			[
				{ offset: 0, transform: 'perspective(120px) rotateX(0deg)', color: from },
				{ offset: 0.25, color: from },
				{ offset: 0.25, color: to },
				{ offset: 1, transform: 'perspective(120px) rotateX(360deg)', color: to },
			],
			TURN,
		);
	};

	/** The letters in color, in the order they were flipped. */
	let order: number[] = [];
	/** The letters waiting their turn to flip back. */
	const unflips = new Map<number, number>();

	const light = (i: number) => {
		if (order.includes(i)) return;
		// Pointed at again before its turn to flip back came: it stays in color.
		clearTimeout(unflips.get(i));
		unflips.delete(i);
		order.push(i);
		letters[i].lit = true;
		settle(i);
	};

	/** The letter the pointer is on, or -1. */
	let current = -1;
	/** Runs while the pointer is off the letters, with some still in color. */
	let jumpTimer = 0;

	const onMove = (e: PointerEvent) => {
		if (e.pointerType === 'touch' || reducedMotion.matches || !lettersEl) return;
		// Measured on the letters' box, which holds still while they turn. The corner is scaled to the window.
		const box = lettersEl.getBoundingClientRect();
		const scale = box.width / lettersEl.offsetWidth;
		const slack = LETTER_SLACK * scale;
		if (
			e.clientX < box.left - slack ||
			e.clientX > box.right + slack ||
			e.clientY < box.top - slack ||
			e.clientY > box.bottom + slack
		) {
			onOff();
			return;
		}
		clearTimeout(jumpTimer);
		jumpTimer = 0;
		const x = (e.clientX - box.left) / scale;
		const target = letters.findIndex(({ end }) => x < end);
		if (target === current) return;

		// A fast pointer skips letters between events: flip those too.
		const step = current < 0 ? 0 : Math.sign(target - current);
		for (let i = current + step; step && i !== target; i += step) light(i);
		current = target;
		light(target);
	};
	const onOff = () => {
		current = -1;
		if (!jumpTimer && order.length) jumpTimer = window.setTimeout(release, JUMP_MS);
	};
	const release = () => {
		jumpTimer = 0;
		order.forEach((i, n) => {
			const timer = window.setTimeout(() => {
				unflips.delete(i);
				letters[i].lit = false;
				settle(i);
			}, n * UNFLIP_STEP_MS);
			unflips.set(i, timer);
		});
		order = [];
	};

	link.addEventListener('pointerenter', onMove);
	link.addEventListener('pointermove', onMove);
	link.addEventListener('pointerleave', onOff);

	return () => {
		disposed = true;
		unflips.forEach((timer) => clearTimeout(timer));
		clearTimeout(jumpTimer);
		link.removeEventListener('pointerenter', onMove);
		link.removeEventListener('pointermove', onMove);
		link.removeEventListener('pointerleave', onOff);
		for (const { el } of letters) {
			for (const animation of el.getAnimations()) animation.cancel();
			el.style.removeProperty('color');
		}
	};
}
