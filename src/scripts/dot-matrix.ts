export const LED_GRID = {
	pitchX: 1008 / 324,
	pitchY: 176 / 56,
	dotRadius: 0.4,
} as const;

export const LED_DOT_MASK_GLSL = /* glsl */ `
float ledDotMask(vec2 gridPos, float radius) {
	vec2 cellLocal = fract(gridPos) - 0.5;
	float dotDist = length(cellLocal);
	float dotAa = max(fwidth(dotDist) * 0.85, 0.025);
	return 1.0 - smoothstep(radius - dotAa, radius + dotAa, dotDist);
}
`;

const SAMPLE_PITCH = 3;
const SAMPLE_FONT_PX = 48;
const LUMINATOR_FONT = `${SAMPLE_FONT_PX}px "Luminator 8X16", monospace`;

export interface LuminatorLine {
	text: string;
	rgb: [number, number, number];
	startRow: number;
}

export async function loadLuminatorFont() {
	try {
		await document.fonts?.load(LUMINATOR_FONT);
	} catch {
		// Proceed with the fallback font.
	}
}

// Text advance in LED columns (includes leading/trailing spaces).
export function measureLuminatorCols(text: string): number {
	const ctx = document.createElement('canvas').getContext('2d');
	if (!ctx) return 0;
	ctx.font = LUMINATOR_FONT;
	return Math.round(ctx.measureText(text).width / SAMPLE_PITCH);
}

// Sample native 48px Luminator dots into a grid of RGBA cells.
export function bakeLuminatorLine(
	spec: LuminatorLine,
	cellData: Uint8Array,
	{ cols, rows }: { cols: number; rows: number },
): number {
	const padY = 8;
	const offW = cols * SAMPLE_PITCH;
	const offH = 64;
	const off = document.createElement('canvas');
	off.width = offW;
	off.height = offH;
	const ctx = off.getContext('2d', { willReadFrequently: true });
	if (!ctx) return 0;

	ctx.clearRect(0, 0, offW, offH);
	ctx.fillStyle = '#ffffff';
	ctx.font = LUMINATOR_FONT;
	ctx.textBaseline = 'alphabetic';
	ctx.textAlign = 'left';
	ctx.fillText(spec.text, 0, padY + SAMPLE_FONT_PX);

	const img = ctx.getImageData(0, 0, offW, offH).data;

	const xEnergy = [0, 0, 0];
	const yEnergy = [0, 0, 0];
	for (let y = 0; y < offH; y++) {
		for (let x = 0; x < offW; x++) {
			const a = img[(y * offW + x) * 4 + 3];
			if (a > 128) {
				xEnergy[x % 3] += a;
				yEnergy[y % 3] += a;
			}
		}
	}
	const phaseX =
		xEnergy[1] >= xEnergy[0] && xEnergy[1] >= xEnergy[2]
			? 1
			: xEnergy[2] >= xEnergy[0]
				? 2
				: 0;
	const phaseY =
		yEnergy[1] >= yEnergy[0] && yEnergy[1] >= yEnergy[2]
			? 1
			: yEnergy[2] >= yEnergy[0]
				? 2
				: 0;

	let minRowIdx = Infinity;
	const rawCoords: [number, number][] = [];
	for (let y = phaseY; y < offH; y += SAMPLE_PITCH) {
		const rowIdx = Math.floor(y / SAMPLE_PITCH);
		for (let x = phaseX; x < offW; x += SAMPLE_PITCH) {
			if (img[(y * offW + x) * 4 + 3] > 110) {
				const colIdx = Math.floor(x / SAMPLE_PITCH);
				if (rowIdx < minRowIdx) minRowIdx = rowIdx;
				rawCoords.push([colIdx, rowIdx]);
			}
		}
	}
	if (!Number.isFinite(minRowIdx)) minRowIdx = 0;

	const [r, g, b] = spec.rgb;
	let maxCol = 0;
	for (let i = 0; i < rawCoords.length; i++) {
		const c = rawCoords[i][0];
		const destRow = spec.startRow + (rawCoords[i][1] - minRowIdx);
		if (c > maxCol) maxCol = c;
		if (c < 0 || c >= cols || destRow < 0 || destRow >= rows)
			continue;
		const idx = (destRow * cols + c) * 4;
		cellData[idx] = r;
		cellData[idx + 1] = g;
		cellData[idx + 2] = b;
		cellData[idx + 3] = 255;
	}

	return maxCol;
}
