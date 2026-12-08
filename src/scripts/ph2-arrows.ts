import * as THREE from 'three';
import { LED_GRID } from './dot-matrix';
import {
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Figma 17:635 ("PH2"): 1705px wide section directly after PH1 (left = 1705),
// rendering the tricolor ">" marquee using the circular LED pixel grid.
const PANEL = {
	left: PH2_SECTION_PX.left,
	top: 12,
	width: PH2_SECTION_PX.right - PH2_SECTION_PX.left,
	height: 176,
	rows: 56,
	// Each chevron macro-dot occupies a 7x7 LED pitch (6x6 lit LEDs + 1-LED dark gap):
	// 13 chevrons * 6 macro-cols => 76 active macro-cols => 76*7 - 1 = 531 LED cols (1652.1px)
	// 7 macro-rows => 7*7 - 1 = 48 LED rows (150.9px), centered with 4-row margin top & bottom
	macroPitch: 7,
	macroLit: 6,
	chevronPeriodCols: 42, // 6 macro-cols * 7 LEDs per chevron
	colorCycleCols: 42 * 3, // 3-color chevron sequence repeats seamlessly every 126 LED cols
	startLedRow: 4,
	activeMacroRows: 7,
	// Whole-chevron fade distances (in LED columns): each ">" chevron fades in uniformly as a unit
	// right next to PH1 (MADNESS) and fades out cleanly right before PH3 (Hack Club).
	edgeFadeCols: 16,
	rightFadeCols: 10,
	// Constant rightward LED marquee speed (LED columns per second; 18 cols/s ~= 56px/s)
	marqueeColsPerSec: 18,
} as const;

const toRgbVec = (hex: number) =>
	new THREE.Vector3(
		((hex >> 16) & 255) / 255,
		((hex >> 8) & 255) / 255,
		(hex & 255) / 255,
	);

// Figma 0:1 palette (C2 Pink, C3 Slate Blue, C1 Peach)
const ARROW_COLORS = [
	toRgbVec(0xeb8996), // C2 Pink
	toRgbVec(0x4f7995), // C3 Slate Blue
	toRgbVec(0xf8bdaf), // C1 Peach
] as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform vec2 uGridSize;
uniform float uDotRadius;
uniform float uMacroPitch;
uniform float uMacroLit;
uniform float uChevronPeriodCols;
uniform vec2 uStartLed;
uniform float uActiveMacroRows;
uniform float uShiftLed;
uniform float uShiftFrac;
uniform float uEdgeFadeCols;
uniform float uRightFadeCols;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
varying vec2 vUv;

float chevronWindow(float chevronStart, float chevronEnd, float windowStart, float windowEnd) {
	float leftFade = smoothstep(0.0, uEdgeFadeCols, chevronStart - windowStart);
	float rightFade = smoothstep(0.0, uRightFadeCols, windowEnd - chevronEnd);
	return leftFade * rightFade;
}

void main() {
	// Physical LED dot-matrix coordinates matching HeadlineDotMatrixOverlay (top-down rows)
	vec2 gridPos = vec2(vUv.x * uGridSize.x, (1.0 - vUv.y) * uGridSize.y);
	float colIdx = floor(gridPos.x);
	float rowIdx = floor(gridPos.y);

	vec2 relLed = vec2(colIdx, rowIdx) - uStartLed;
	if (relLed.y < 0.0) discard;

	float macroRow = floor(relLed.y / uMacroPitch);
	if (macroRow >= uActiveMacroRows) discard;

	// Shift pattern rightward in integer LED columns across the fixed physical LED grid
	float shiftedX = relLed.x - uShiftLed;
	float patternX = mod(shiftedX, uChevronPeriodCols);
	float localMacroCol = floor(patternX / uMacroPitch);

	// 1-LED dark gap between adjacent macro-dots so chevron blocks stay crisp
	float subX = mod(patternX, uMacroPitch);
	float subY = mod(relLed.y, uMacroPitch);
	if (subX >= uMacroLit || subY >= uMacroLit) discard;

	// Chamfer the 4 outer corner LEDs of each 6x6 macro-block to echo the Doto rounded dot shape
	bool isCorner =
		(subX < 0.5 || subX > uMacroLit - 1.5) &&
		(subY < 0.5 || subY > uMacroLit - 1.5);
	if (isCorner) discard;

	// Repeating ">" chevrons (period 6 macro-columns, 7 macro-rows tall)
	float chevronCol = 3.0 - abs(macroRow - 3.0);
	if (abs(localMacroCol - chevronCol) > 0.25) discard;

	// Evaluate fade uniformly per whole ">" chevron (constant across all pixels of a chevron)
	// so each chevron fades in/out cleanly as a single crisp LED glyph with zero gradient overlay
	// and zero clipping at either edge.
	float chevronIdx = floor(shiftedX / uChevronPeriodCols);
	float chevronStartX = chevronIdx * uChevronPeriodCols + uShiftLed + uShiftFrac;
	float chevronWidthCols = 3.0 * uMacroPitch + uMacroLit; // 27 LED cols wide
	float chevronEndX = chevronStartX + chevronWidthCols;

	float lit = chevronWindow(chevronStartX, chevronEndX, 0.0, uGridSize.x);
	if (lit < 0.01) discard;

	// Cycle each marching chevron cleanly through the 3 palette colors (C2 -> C3 -> C1)
	float colorSlot = mod(mod(chevronIdx, 3.0) + 3.0, 3.0);
	vec3 arrowColor = colorSlot < 0.5 ? uColor0 : (colorSlot < 1.5 ? uColor1 : uColor2);

	// Exact same per-fragment circular LED dot SDF as HeadlineDotMatrixOverlay
	vec2 cellLocal = fract(gridPos) - 0.5;
	float dotDist = length(cellLocal);
	float dotAa = max(fwidth(dotDist) * 0.85, 0.025);
	float dotMask = 1.0 - smoothstep(uDotRadius - dotAa, uDotRadius + dotAa, dotDist);
	if (dotMask < 0.01) discard;

	gl_FragColor = vec4(arrowColor, dotMask * lit);
}
`;

function buildArrowsGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = PANEL.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(PANEL.left + PANEL.width) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (PANEL.width * worldPerPx);
	const subdivisions = 160;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0022;

		const yTop = halfB - (PANEL.top / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB - ((PANEL.top + PANEL.height) / RIBBON_HEIGHT_PX) * faceHeight;

		const topPts: THREE.Vector3[] = [];
		const botPts: THREE.Vector3[] = [];
		const uVals: number[] = [];

		const firstSample = sampler.sampleAtOutwardArc(sStart);
		const forwardIsRight = firstSample.forwardIsRight;

		for (let i = 0; i <= subdivisions; i++) {
			const frac = i / subdivisions;
			const s = sStart + span * frac;
			const sample = sampler.sampleAtOutwardArc(s);
			const base = sample.center
				.clone()
				.addScaledVector(sample.U, surfaceOffset);
			topPts.push(base.clone().addScaledVector(sample.upDir, yTop));
			botPts.push(base.clone().addScaledVector(sample.upDir, yBot));
			uVals.push(forwardIsRight ? frac * uMax : (1 - frac) * uMax);
		}

		const pushTri = (
			a: THREE.Vector3,
			ua: number,
			va: number,
			b: THREE.Vector3,
			ub: number,
			vb: number,
			c: THREE.Vector3,
			uc: number,
			vc: number,
		) => {
			positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
			uvs.push(ua, va, ub, vb, uc, vc);
		};

		for (let i = 0; i < subdivisions; i++) {
			const bl = botPts[i];
			const br = botPts[i + 1];
			const tr = topPts[i + 1];
			const tl = topPts[i];
			const u0 = uVals[i];
			const u1 = uVals[i + 1];

			if (forwardIsRight) {
				pushTri(bl, u0, 0, br, u1, 0, tr, u1, 1);
				pushTri(bl, u0, 0, tr, u1, 1, tl, u0, 1);
			} else {
				pushTri(br, u1, 0, bl, u0, 0, tl, u0, 1);
				pushTri(br, u1, 0, tl, u0, 1, tr, u1, 1);
			}
		}
	}

	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		'position',
		new THREE.Float32BufferAttribute(positions, 3),
	);
	geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
	geometry.computeVertexNormals();
	return geometry;
}

export class Ph2ArrowsOverlay {
	readonly mesh: THREE.Mesh;
	private readonly material: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private marqueeCol = 0;
	private lastNow = -Infinity;
	private disposed = false;

	constructor(
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uGridSize: { value: new THREE.Vector2(PANEL.width / LED_GRID.pitchX, PANEL.rows) },
				uDotRadius: { value: LED_GRID.dotRadius },
				uMacroPitch: { value: PANEL.macroPitch },
				uMacroLit: { value: PANEL.macroLit },
				uChevronPeriodCols: { value: PANEL.chevronPeriodCols },
				uStartLed: {
					value: new THREE.Vector2(0, PANEL.startLedRow),
				},
				uActiveMacroRows: { value: PANEL.activeMacroRows },
				uShiftLed: { value: 0 },
				uShiftFrac: { value: 0 },
				uEdgeFadeCols: { value: PANEL.edgeFadeCols },
				uRightFadeCols: { value: PANEL.rightFadeCols },
				uColor0: { value: ARROW_COLORS[0] },
				uColor1: { value: ARROW_COLORS[1] },
				uColor2: { value: ARROW_COLORS[2] },
			},
		});

		const geometry = buildArrowsGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.55;
	}

	needsAnimation(visible: boolean): boolean {
		return !this.disposed && !this.reducedMotion && visible;
	}

	update(now: number, visible: boolean): boolean {
		if (!this.needsAnimation(visible)) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0
				? Math.min(Math.max(0, (now - this.lastNow) / 1000), 0.05)
				: 0;
		this.lastNow = now;
		if (dt <= 0) return false;

		this.marqueeCol =
			(this.marqueeCol + dt * PANEL.marqueeColsPerSec) %
			PANEL.colorCycleCols;
		const intCol = Math.floor(this.marqueeCol);
		this.material.uniforms.uShiftLed.value = intCol;
		this.material.uniforms.uShiftFrac.value = this.marqueeCol - intCol;
		return true;
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.mesh.geometry.dispose();
		this.mesh.geometry = buildArrowsGeometry(
			sampler,
			radialThickness,
			faceHeight,
		);
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.material.dispose();
	}
}
