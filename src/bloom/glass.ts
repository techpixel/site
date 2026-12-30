import { h } from './ui';

const SVG = 'http://www.w3.org/2000/svg';
/** How far in from its edge the glass is curved, and how far that bends what's behind it. */
const RIM = 26;
const BEND = 64;
let count = 0;

/**
 * Turns an element into Liquid Glass: clear in the middle, bending what's behind it round the edge. Only Chromium can run
 * an SVG filter on a backdrop; elsewhere it stays the frosted glass of .bl-liquid.
 */
export function liquidGlass(el: HTMLElement, radius: number) {
	if (!('userAgentData' in navigator)) return;
	const width = el.offsetWidth;
	const height = el.offsetHeight;
	const map = h('canvas', { width, height });
	const ctx = map.getContext('2d')!;
	const image = ctx.createImageData(width, height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			// The nearest edge of the rounded box, and which way it is.
			const px = x + 0.5 - width / 2;
			const py = y + 0.5 - height / 2;
			const qx = Math.abs(px) - (width / 2 - radius);
			const qy = Math.abs(py) - (height / 2 - radius);
			const corner = qx > 0 && qy > 0;
			const length = Math.hypot(qx, qy) || 1;
			const depth = radius - (corner ? length : Math.max(qx, qy));
			const curve = Math.max(0, 1 - Math.max(0, depth) / RIM) ** 2;
			const nx = (corner ? qx / length : Number(qx > qy)) * Math.sign(px);
			const ny = (corner ? qy / length : Number(qy >= qx)) * Math.sign(py);
			image.data.set([128 - nx * curve * 127, 128 - ny * curve * 127, 128, 255], (y * width + x) * 4);
		}
	}
	ctx.putImageData(image, 0, 0);

	const make = (name: string, attrs: Record<string, string | number>, ...children: Element[]) => {
		const node = document.createElementNS(SVG, name);
		for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
		node.append(...children);
		return node;
	};
	const id = `bl-glass-${count++}`;
	el.append(make('svg', { width: 0, height: 0, style: 'position:absolute', 'aria-hidden': 'true' },
		make('filter', { id, filterUnits: 'userSpaceOnUse', x: 0, y: 0, width, height, 'color-interpolation-filters': 'sRGB' },
			make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 3, result: 'soft' }),
			make('feImage', { href: map.toDataURL(), x: 0, y: 0, width, height, preserveAspectRatio: 'none', result: 'map' }),
			make('feDisplacementMap', { in: 'soft', in2: 'map', scale: BEND, xChannelSelector: 'R', yChannelSelector: 'G' }))));
	el.style.backdropFilter = `url(#${id}) saturate(1.6)`;
}
