import * as THREE from 'three';

export const LED_GRID = {
	pitchX: 1008 / 324,
	pitchY: 176 / 56,
	dotRadius: 0.4,
} as const;

const toRgbVec = (hex: number) =>
	new THREE.Vector3(
		((hex >> 16) & 255) / 255,
		((hex >> 8) & 255) / 255,
		(hex & 255) / 255,
	);

// Figma 0:1 palette (C2 Pink, C3 Slate Blue, C1 Peach) and 7x7 macro-dot ">" chevron specs
export const TRICOLOR_CHEVRON = {
	macroPitch: 7,
	macroLit: 6,
	chevronPeriodCols: 42, // 6 macro-cols * 7 LEDs per chevron
	colorCycleCols: 42 * 3, // 3-color chevron sequence repeats seamlessly every 126 LED cols
	startLedRow: 4,
	activeMacroRows: 7,
	edgeFadeCols: 52,
	rightFadeCols: 10,
	marqueeColsPerSec: 18,
	colors: [
		toRgbVec(0xeb8996), // C2 Pink
		toRgbVec(0x4f7995), // C3 Slate Blue
		toRgbVec(0xf8bdaf), // C1 Peach
	] as const,
} as const;

export const LED_DOT_MASK_GLSL = /* glsl */ `
float ledDotMask(vec2 gridPos, float radius) {
	vec2 cellLocal = fract(gridPos) - 0.5;
	float dotDist = length(cellLocal);
	float dotAa = max(fwidth(dotDist) * 0.85, 0.025);
	float dot = 1.0 - smoothstep(radius - dotAa, radius + dotAa, dotDist);
	// Zoomed out, dots under ~4 screen px apart beat against the pixel grid: whole rows of them fall between pixel
	// centres and read as black bands across the text. They fade to their average coverage instead, reaching it at
	// 2 px apart (cells per screen px from the continuous position, as fract jumps at every cell edge).
	vec2 footprint = fwidth(gridPos);
	float cellsPerPx = max(footprint.x, footprint.y);
	return mix(dot, min(1.0, 3.14159265 * radius * radius), smoothstep(0.25, 0.5, cellsPerPx));
}
`;

export const TRICOLOR_CHEVRON_GLSL = /* glsl */ `
float chevronWindow(
	float colIdx,
	float chevronEnd,
	float windowStart,
	float windowEnd,
	float edgeFadeCols,
	float rightFadeCols,
	float leftFadeBypass
) {
	float leftFade = mix(
		smoothstep(0.0, edgeFadeCols, (colIdx + 0.5) - windowStart),
		1.0,
		leftFadeBypass
	);
	float rightFade = smoothstep(0.0, rightFadeCols, windowEnd - chevronEnd);
	return leftFade * rightFade;
}

vec4 sampleTricolorChevron(
	float colIdx,
	float rowIdx,
	float windowStart,
	float windowEnd,
	float leftFadeBypass,
	float shiftLed,
	float shiftFrac,
	vec3 color0,
	vec3 color1,
	vec3 color2
) {
	const float macroPitch = ${TRICOLOR_CHEVRON.macroPitch.toFixed(1)};
	const float macroLit = ${TRICOLOR_CHEVRON.macroLit.toFixed(1)};
	const float chevronPeriodCols = ${TRICOLOR_CHEVRON.chevronPeriodCols.toFixed(1)};
	const float startLedRow = ${TRICOLOR_CHEVRON.startLedRow.toFixed(1)};
	const float activeMacroRows = ${TRICOLOR_CHEVRON.activeMacroRows.toFixed(1)};
	const float edgeFadeCols = ${TRICOLOR_CHEVRON.edgeFadeCols.toFixed(1)};
	const float rightFadeCols = ${TRICOLOR_CHEVRON.rightFadeCols.toFixed(1)};

	float relY = rowIdx - startLedRow;
	if (relY < 0.0) return vec4(0.0);

	float macroRow = floor(relY / macroPitch);
	if (macroRow >= activeMacroRows) return vec4(0.0);

	float shiftedX = colIdx - shiftLed;
	float patternX = mod(shiftedX, chevronPeriodCols);
	float localMacroCol = floor(patternX / macroPitch);

	float subX = mod(patternX, macroPitch);
	float subY = mod(relY, macroPitch);
	if (subX >= macroLit || subY >= macroLit) return vec4(0.0);

	bool isCorner =
		(subX < 0.5 || subX > macroLit - 1.5) &&
		(subY < 0.5 || subY > macroLit - 1.5);
	if (isCorner) return vec4(0.0);

	float chevronCol = 3.0 - abs(macroRow - 3.0);
	if (abs(localMacroCol - chevronCol) > 0.25) return vec4(0.0);

	float chevronIdx = floor(shiftedX / chevronPeriodCols);
	float chevronStartX = chevronIdx * chevronPeriodCols + shiftLed + shiftFrac;
	float chevronWidthCols = 3.0 * macroPitch + macroLit;
	float chevronEndX = chevronStartX + chevronWidthCols;

	float lit = chevronWindow(
		colIdx,
		chevronEndX,
		windowStart,
		windowEnd,
		edgeFadeCols,
		rightFadeCols,
		leftFadeBypass
	);
	if (lit < 0.01) return vec4(0.0);

	float colorSlot = mod(mod(chevronIdx, 3.0) + 3.0, 3.0);
	vec3 arrowColor = colorSlot < 0.5 ? color0 : (colorSlot < 1.5 ? color1 : color2);
	return vec4(arrowColor, lit);
}
`;

export class TricolorMarqueeClock {
	private col = 0;
	private lastNow = -Infinity;
	readonly reducedMotion =
		typeof matchMedia === 'function' &&
		matchMedia('(prefers-reduced-motion: reduce)').matches;

	get intCol(): number {
		return Math.floor(this.col);
	}

	get fracCol(): number {
		return this.col - Math.floor(this.col);
	}

	update(now: number, active: boolean): boolean {
		if (this.reducedMotion || !active) {
			this.lastNow = -Infinity;
			return false;
		}
		const dt =
			this.lastNow >= 0
				? Math.min(Math.max(0, (now - this.lastNow) / 1000), 0.05)
				: 0;
		this.lastNow = now;
		if (dt <= 0) return false;

		this.col =
			(this.col + dt * TRICOLOR_CHEVRON.marqueeColsPerSec) %
			TRICOLOR_CHEVRON.colorCycleCols;
		return true;
	}
}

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
