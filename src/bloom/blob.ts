import { h, onFrames, reducedMotion } from './ui';
import type { Contact } from './data';

// Onboarding's mascot (KithBlob.swift). Every figure is the same data, four lobes of 64 radii each, so any one morphs into
// any other by interpolating numbers. Lobes 0 and 1 are solid; 2 and 3 are holes, wound the other way.

const SAMPLES = 64;
interface Lobe {
	x: number;
	y: number;
	scale: number;
	radii: number[];
}
type Figure = Lobe[];

const { PI, abs, acos, cos, max, min, sin, sqrt } = Math;
const radii = (shape: (angle: number) => number) => Array.from({ length: SAMPLES }, (_, i) => shape((2 * PI * i) / SAMPLES));
const round = radii(() => 1);
const lobe = (x: number, y: number, scale: number, r = round): Lobe => ({ x, y, scale, radii: r });
const hidden = (x = 0.5, y = 0.5) => lobe(x, y, 0);

/** The radii of a convex polygon around the origin. */
const polygon = (...points: [number, number][]) =>
	radii((angle) => {
		let nearest = Infinity;
		points.forEach(([ax, ay], i) => {
			const [bx, by] = points[(i + 1) % points.length];
			const nx = by - ay;
			const ny = -(bx - ax);
			const along = cos(angle) * nx + sin(angle) * ny;
			if (along > 0.0001) nearest = min(nearest, (ax * nx + ay * ny) / along);
		});
		return nearest;
	});
const squircle = radii((a) => (cos(a) ** 4 + sin(a) ** 4) ** -0.25);

const SEED: Figure = [
	lobe(0.5, 0.54, 0.44, radii((angle) => {
		const turned = angle - 0.28;
		const oval = 1 / sqrt((cos(turned) / 0.62) ** 2 + sin(turned) ** 2);
		return oval * (1 + 0.34 * max(0, -sin(turned)) ** 5) + 0.01 * sin(angle * 9);
	})),
	hidden(), hidden(), hidden(),
];
const STAR: Figure = [
	lobe(0.5, 0.5, 0.5, [
		0.6208, 0.6553, 0.7045, 0.7643, 0.8267, 0.8871, 0.938, 0.9721, 0.985, 0.9783, 0.9285, 0.8027, 0.6453, 0.5573, 0.5152, 0.4966,
		0.4938, 0.5046, 0.5307, 0.5779, 0.6572, 0.772, 0.882, 0.9479, 0.9331, 0.8558, 0.7665, 0.6914, 0.6389, 0.6028, 0.5836, 0.5795,
		0.5911, 0.6198, 0.668, 0.7349, 0.8072, 0.876, 0.9377, 0.9841, 1, 0.948, 0.8535, 0.7561, 0.6808, 0.6309, 0.6008, 0.586,
		0.5844, 0.596, 0.623, 0.6677, 0.7178, 0.7742, 0.835, 0.88, 0.8805, 0.8185, 0.7302, 0.6619, 0.6212, 0.5992, 0.5929, 0.6002,
	]),
	hidden(), hidden(), hidden(),
];
const PERSON: Figure = [
	lobe(0.5, 0.78, 0.34, radii((angle) => {
		const ellipse = 1 / sqrt((cos(angle) / 1.08) ** 2 + (sin(angle) / 0.78) ** 2);
		return sin(angle) > 0 ? min(ellipse, 0.42 / max(sin(angle), 0.0001)) : ellipse;
	})),
	lobe(0.5, 0.26, 0.19),
	hidden(), hidden(),
];
const TANGENT = acos(1 / 2);
const PIN: Figure = [
	lobe(0.5, 0.34, 0.29, radii((angle) => {
		// How far round from the tip, which points down.
		const fromTip = abs(Math.atan2(sin(angle - PI / 2), cos(angle - PI / 2)));
		return fromTip < TANGENT ? 1 / cos(fromTip - TANGENT) : 1;
	})),
	hidden(0.5, 0.34),
	lobe(0.5, 0.325, 0.1),
	hidden(),
];
const PHOTOS: Figure = [
	lobe(0.5, 0.5, 0.45, squircle),
	hidden(),
	lobe(0.33, 0.34, 0.075),
	lobe(0.54, 0.72, 0.23, polygon([0, -1], [1, 0.55], [-1, 0.55])),
];
const CALENDAR: Figure = [
	lobe(0.5, 0.5, 0.45, squircle),
	hidden(),
	lobe(0.5, 0.34, 0.31, polygon([-1, -0.09], [1, -0.09], [1, 0.09], [-1, 0.09])),
	lobe(0.62, 0.62, 0.1, polygon([-1, -1], [1, -1], [1, 1], [-1, 1])),
];

/** The figures in the order onboarding meets them; stages in between are morphs. */
const FIGURES = [SEED, STAR, STAR, PERSON, PIN, PHOTOS, CALENDAR, STAR];
export const STAGE = { seed: 0, star: 1, filled: 2, person: 3, pin: 4, photos: 5, calendar: 6, small: 7 } as const;

function outline(stage: number, time: number, ripple: number, width: number, height: number): Path2D {
	const at = min(max(stage, 0), FIGURES.length - 1);
	const low = Math.floor(at);
	const t = at - low;
	const from = FIGURES[low];
	const to = FIGURES[min(low + 1, FIGURES.length - 1)];
	const path = new Path2D();
	from.forEach((a, slot) => {
		const b = to[slot];
		const mix = (p: number, q: number) => p + (q - p) * t;
		const scale = mix(a.scale, b.scale);
		if (scale <= 0.0005) return;
		const cx = mix(a.x, b.x);
		const cy = mix(a.y, b.y);
		// Two slow waves run round every edge, opposite ways.
		const points = a.radii.map((r, i): [number, number] => {
			const angle = (2 * PI * i) / SAMPLES;
			const wave = 0.022 * ripple * (0.6 * sin(angle * 3 + time * 0.9 + slot) + 0.4 * sin(angle * 5 - time * 0.7 + slot * 1.7));
			const reach = scale * mix(r, b.radii[i]) * (1 + wave);
			return [(cx + reach * cos(angle)) * width, (cy + reach * sin(angle)) * height];
		});
		if (slot >= 2) points.reverse();
		// Catmull-Rom through every point.
		const n = points.length;
		path.moveTo(...points[0]);
		for (let i = 0; i < n; i++) {
			const p = points[(i - 1 + n) % n];
			const s = points[i];
			const e = points[(i + 1) % n];
			const q = points[(i + 2) % n];
			path.bezierCurveTo(s[0] + (e[0] - p[0]) / 6, s[1] + (e[1] - p[1]) / 6, e[0] - (q[0] - s[0]) / 6, e[1] - (q[1] - s[1]) / 6, ...e);
		}
		path.closePath();
	});
	return path;
}

/** A value that follows its target like SwiftUI's springs. */
export class Spring {
	private velocity = 0;
	value: number;
	constructor(public target: number, private response: number, private damping: number) {
		this.value = target;
	}
	jump(to: number) {
		this.value = this.target = to;
		this.velocity = 0;
	}
	step(dt: number) {
		if (reducedMotion()) return this.jump(this.target);
		const omega = (2 * PI) / this.response;
		for (let left = min(dt, 0.064); left > 0; left -= 0.004) {
			const step = min(left, 0.004);
			this.velocity += (omega * omega * (this.target - this.value) - 2 * this.damping * omega * this.velocity) * step;
			this.value += this.velocity * step;
		}
	}
}

const PAD = 14;
const WIDTH = 218;
const HEIGHT = 221;

/** The blob on screen: an outline early on, a mint mass later, crisp on the left and melting into blur on the right. */
export function createBlob() {
	const canvas = h('canvas', { className: 'bl-blob', attrs: { 'aria-hidden': 'true' } });
	const ctx = canvas.getContext('2d')!;
	const crisp = document.createElement('canvas');
	const soft = document.createElement('canvas');
	const grain = document.createElement('canvas');
	const stage = new Spring(0, 0.34, 0.8);
	const fill = new Spring(0, 0.52, 0.86);
	const place = {
		side: new Spring(218, 0.52, 0.86),
		x: new Spring(196.5, 0.52, 0.86),
		y: new Spring(261.564, 0.52, 0.86),
		turn: new Spring(0, 0.52, 0.86),
		pop: new Spring(0.2, 0.5, 0.62),
		opacity: new Spring(0, 0.52, 0.86),
		keyboard: new Spring(0, 0.4, 1),
		drift: new Spring(0, 0.52, 0.86),
	};
	/** How far the page has risen for the keyboard. */
	let lift = 0;
	let pulsedAt = -Infinity;
	let pixels = 0;
	let last = 0;

	const size = () => {
		const next = min(3, max(1, devicePixelRatio * 1.25));
		if (next === pixels) return;
		pixels = next;
		for (const c of [canvas, crisp, soft, grain]) {
			c.width = Math.round((WIDTH + PAD * 2) * pixels);
			c.height = Math.round((HEIGHT + PAD * 2) * pixels);
		}
		// Film grain: four pixels in ten, pulled a little way to grey.
		const g = grain.getContext('2d')!;
		const data = g.createImageData(grain.width, grain.height);
		for (let i = 0; i < data.data.length; i += 4) {
			if (Math.random() < 0.6) continue;
			data.data.fill(102, i, i + 3);
			data.data[i + 3] = 36;
		}
		g.putImageData(data, 0, 0);
	};
	/** Keeps part of a layer, fading between two fractions of the figure's width; nothing outside its frame. */
	const mask = (c: CanvasRenderingContext2D, from: number, to: number, left: number, right: number) => {
		const gradient = c.createLinearGradient(0, 0, WIDTH, 0);
		gradient.addColorStop(from, `rgba(0,0,0,${left})`);
		gradient.addColorStop(to, `rgba(0,0,0,${right})`);
		c.globalCompositeOperation = 'destination-in';
		c.fillStyle = gradient;
		c.fillRect(0, 0, WIDTH, HEIGHT);
	};
	const layer = (c: HTMLCanvasElement) => {
		const context = c.getContext('2d')!;
		context.setTransform(1, 0, 0, 1, 0, 0);
		context.globalCompositeOperation = 'source-over';
		context.shadowColor = 'transparent';
		context.clearRect(0, 0, c.width, c.height);
		context.setTransform(pixels, 0, 0, pixels, PAD * pixels, PAD * pixels);
		return context;
	};

	onFrames(canvas, 60, (now) => {
		size();
		const dt = last ? now - last : 0;
		last = now;
		for (const spring of [stage, fill, ...Object.values(place)]) spring.step(dt);
		const time = reducedMotion() ? 0 : now;
		const since = performance.now() - pulsedAt;
		const ripple = reducedMotion() ? 0 : 1 + (since < 700 ? 1.8 * (1 - since / 700) : 0);
		const path = outline(stage.value, time, ripple, WIDTH, HEIGHT);
		const filled = min(1, max(0, fill.value));

		const out = layer(canvas);
		if (filled > 0.002) {
			const a = layer(crisp);
			a.fillStyle = '#60e5ab';
			a.fill(path);
			mask(a, 0.4, 0.78, 1, 0);
			const b = layer(soft);
			// Only the shadow lands on the canvas: a blur every browser can draw.
			b.shadowColor = 'rgba(96,229,171,0.86)';
			b.shadowBlur = 12 * pixels;
			b.shadowOffsetX = soft.width * 2;
			b.save();
			b.translate(-(soft.width * 2) / pixels, 0);
			b.fillStyle = '#000';
			b.fill(path);
			b.restore();
			b.shadowColor = 'transparent';
			mask(b, 0.36, 0.74, 0, 1);
			out.setTransform(1, 0, 0, 1, 0, 0);
			out.drawImage(crisp, 0, 0);
			out.drawImage(soft, 0, 0);
			out.globalCompositeOperation = 'source-atop';
			out.drawImage(grain, 0, 0);
			if (filled < 1) {
				out.globalCompositeOperation = 'destination-in';
				out.globalAlpha = filled;
				out.fillRect(0, 0, canvas.width, canvas.height);
				out.globalAlpha = 1;
			}
			out.globalCompositeOperation = 'source-over';
			out.setTransform(pixels, 0, 0, pixels, PAD * pixels, PAD * pixels);
		}
		if (filled < 0.998) {
			out.strokeStyle = `rgba(36,33,29,${1 - filled})`;
			out.lineWidth = WIDTH / max(1, place.side.value);
			out.stroke(path);
		}

		// SwiftUI scales it about the middle of the screen, so it moves in as it shrinks.
		const shrink = place.pop.value * (1 - 0.32 * place.keyboard.value);
		const x = 196.5 + (place.x.value - 196.5) * shrink + place.drift.value;
		const y = 426 + (place.y.value - 426) * shrink - lift * 0.45 * place.keyboard.value;
		const s = (place.side.value / WIDTH) * shrink;
		const breatheX = 1 + 0.012 * sin(time * 0.42);
		const breatheY = 1 + 0.012 * cos(time * 0.35);
		canvas.style.opacity = String(min(1, max(0, place.opacity.value)));
		canvas.style.transform =
			`translate(${x - WIDTH / 2 - PAD}px, ${y - HEIGHT / 2 - PAD}px) rotate(${place.turn.value + 1.6 * sin(time * 0.22)}deg) scale(${s * breatheX}, ${s * breatheY})`;
	});

	return {
		canvas,
		stage,
		fill,
		place,
		/** Sends a bigger ripple through it, once per key. */
		pulse: () => void (pulsedAt = performance.now()),
		setLift: (px: number) => void (px > 0 && (lift = px)),
	};
}

/** A friend's colour, drifting slowly behind a page. */
export function driftingBlob(friend: Contact, length: number, x: number, y: number, seed: number) {
	const { src, width, height } = friend.blob;
	const fit = length / max(width, height);
	const img = h('img', {
		className: 'bl-drift',
		src,
		alt: '',
		draggable: false,
		style: `width:${width * fit}px;height:${height * fit}px;left:${x - (width * fit) / 2}px;top:${y - (height * fit) / 2}px`,
	});
	const wander = length * 0.08;
	onFrames(img, 30, (now) => {
		const t = reducedMotion() ? 0 : now;
		img.style.transform =
			`translate(${wander * sin(t * 0.07 + seed * 2.3)}px, ${wander * cos(t * 0.06 + seed * 0.9)}px) scale(${1 + 0.05 * sin(t * 0.13 + seed * 1.7)}) rotate(${6 * sin(t * 0.09 + seed)}deg)`;
	});
	return img;
}
