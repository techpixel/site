import * as THREE from 'three';
import {
	bakeLuminatorLine,
	LED_DOT_MASK_GLSL,
	LED_GRID,
	loadLuminatorFont,
	TRICOLOR_CHEVRON,
	TRICOLOR_CHEVRON_GLSL,
	type LuminatorLine,
	type TricolorMarqueeClock,
} from './dot-matrix';
import {
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Figma 41:3332 ("headline"): 1008x176 rounded panel at (683, 12), 49.778px Luminator 8X16 (324x56 LED matrix)
export const HEADLINE_PANEL_PX = {
	left: 683,
	width: 1008,
	cols: 324,
} as const;

const PANEL = {
	left: HEADLINE_PANEL_PX.left,
	top: 12,
	width: HEADLINE_PANEL_PX.width,
	height: 176,
	radius: 8,
	cols: HEADLINE_PANEL_PX.cols, // 1008 / (49.778 / 16) = 324 exact columns
	rows: 56, // 3 top margin + 16 + 1 + 16 + 1 + 16 + 3 bottom margin
} as const;

const SCROLL_FADE = {
	startRad: 0.08,
	endRad: 1.2,
	fadeInEndRad: 0.24,
	slideCols: 230,
	whiteSlideCols: 295,
	textEdgeFadeCols: 36,
	ph2StartCol: (PH2_SECTION_PX.left - PANEL.left) / LED_GRID.pitchX,
} as const;

interface LineSpec extends LuminatorLine {
	delayMs: number;
	durationMs: number;
}

const LINES: LineSpec[] = [
	{
		text: 'IS A DESIGNER AND PROGRAMMER',
		rgb: [255, 255, 255],
		startRow: 3,
		delayMs: 0,
		durationMs: 1200,
	},
	{
		text: '          WHO IS SPIRALING INTO MADNESS',
		rgb: [235, 137, 150], // #eb8996 (--c2)
		startRow: 20,
		delayMs: 140,
		durationMs: 1350,
	},
	{
		text: 'STUDYING CS @ PURDUE',
		rgb: [255, 255, 255],
		startRow: 37,
		delayMs: 280,
		durationMs: 1100,
	},
];

// Blank separator rows between lines: row 19 (between line 0 & 1) and row 36 (between line 1 & 2)
const SPLIT_ROW_0 = 19.5;
const SPLIT_ROW_1 = 36.5;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform sampler2D uCellsMap;
uniform vec2 uPanelSize;
uniform vec2 uGridSize;
uniform float uRadius;
uniform float uDotRadius;
uniform float uShift0;
uniform float uShift1;
uniform float uShift2;
uniform float uSplitRow0;
uniform float uSplitRow1;
uniform float uTextEdgeFadeCols;
uniform float uShiftLed;
uniform float uShiftFrac;
uniform float uWordmarkEdgeCol;
uniform float uArrowWindowStartCol;
uniform vec3 uAccentPrev;
uniform vec3 uAccentNext;
uniform float uAccentProgress;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
varying vec2 vUv;

${LED_DOT_MASK_GLSL}
${TRICOLOR_CHEVRON_GLSL}

void main() {
	// Exact rounded-rectangle SDF clip (8px corner radius)
	vec2 px = vUv * uPanelSize;
	vec2 halfSize = uPanelSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uRadius);
	float boxDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
	float boxAa = max(fwidth(boxDist), 0.5);
	float panelAlpha = 1.0 - smoothstep(-boxAa, boxAa, boxDist);
	if (panelAlpha < 0.01) discard;

	// Uniform physical LED dot-matrix coordinates (top-down row index)
	vec2 gridPos = vec2(vUv.x * uGridSize.x, (1.0 - vUv.y) * uGridSize.y);
	float dotMask = ledDotMask(gridPos, uDotRadius);
	if (dotMask < 0.01) discard;

	float colIdx = floor(gridPos.x);
	float rowIdx = floor(gridPos.y);
	float localTextFade = uTextEdgeFadeCols > 0.01
		? smoothstep(0.0, uTextEdgeFadeCols, (colIdx + 0.5) - uWordmarkEdgeCol)
		: 1.0;

	float shiftCols = rowIdx < uSplitRow0 ? uShift0 : (rowIdx < uSplitRow1 ? uShift1 : uShift2);
	float srcCol = colIdx - shiftCols;

	vec3 textColor = vec3(0.0);
	float textLit = 0.0;
	if (colIdx >= ceil(uWordmarkEdgeCol) && localTextFade > 0.001 && srcCol >= 0.0 && srcCol < uGridSize.x && rowIdx >= 0.0 && rowIdx < uGridSize.y) {
		vec2 cellUv = vec2((srcCol + 0.5) / uGridSize.x, (rowIdx + 0.5) / uGridSize.y);
		vec4 cell = texture2D(uCellsMap, cellUv);
		if (cell.a > 0.5) {
			if (rowIdx >= uSplitRow0 && rowIdx < uSplitRow1) {
				float waveFront = mix(0.0, 1.22, uAccentProgress);
				float accentMix = 1.0 - smoothstep(
					waveFront - 0.22,
					waveFront,
					(colIdx + 0.5) / uGridSize.x
				);
				textColor = mix(uAccentPrev, uAccentNext, accentMix);
			} else {
				textColor = cell.rgb;
			}
			textLit = 1.0;
		}
	}

	vec4 arrow = vec4(0.0);
	if (uArrowWindowStartCol < uGridSize.x) {
		arrow = sampleTricolorChevron(
			colIdx,
			rowIdx,
			uArrowWindowStartCol,
			10000.0,
			0.0,
			uShiftLed,
			uShiftFrac,
			uColor0,
			uColor1,
			uColor2
		);
	}

	float tWeight = textLit * localTextFade;
	float aWeight = arrow.a;
	float sumWeight = tWeight + aWeight;
	if (sumWeight < 0.01) discard;

	vec3 ledColor = (textColor * tWeight + arrow.rgb * aWeight) / sumWeight;
	float alpha = dotMask * clamp(sumWeight, 0.0, 1.0) * panelAlpha;
	if (alpha < 0.01) discard;
	gl_FragColor = vec4(ledColor, alpha);
}
`;

function buildPanelOverlayGeometry(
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
	const subdivisions = 96;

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

export class HeadlineDotMatrixOverlay {
	readonly mesh: THREE.Mesh;
	readonly readyPromise: Promise<void>;
	private readonly cellData: Uint8Array;
	private readonly cellsTexture: THREE.DataTexture;
	private readonly material: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private lineMaxCols: number[] = [0, 0, 0];
	private introShifts: number[] = [-(PANEL.cols + 2), -(PANEL.cols + 2), -(PANEL.cols + 2)];
	private scrollShifts: [number, number, number] = [0, 0, 0];
	private lastShifts: number[] = [Number.NaN, Number.NaN, Number.NaN];
	private ready = false;
	private started = false;
	private settled = false;
	private disposed = false;
	private elapsedMs = 0;
	private lastNow = 0;
	private scrollProgress = 0;
	private readonly onUpdate?: () => void;

	constructor(
		_renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		// Tiny 324x56 RGBA cell bitmap (72 KB total) — individual circular LED dots are rendered procedurally in GLSL
		this.cellData = new Uint8Array(PANEL.cols * PANEL.rows * 4);
		this.cellsTexture = new THREE.DataTexture(
			this.cellData,
			PANEL.cols,
			PANEL.rows,
			THREE.RGBAFormat,
		);
		this.cellsTexture.minFilter = THREE.NearestFilter;
		this.cellsTexture.magFilter = THREE.NearestFilter;
		this.cellsTexture.generateMipmaps = false;
		this.cellsTexture.flipY = false;
		this.cellsTexture.needsUpdate = true;

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uCellsMap: { value: this.cellsTexture },
				uPanelSize: { value: new THREE.Vector2(PANEL.width, PANEL.height) },
				uGridSize: { value: new THREE.Vector2(PANEL.cols, PANEL.rows) },
				uRadius: { value: PANEL.radius },
				uDotRadius: { value: LED_GRID.dotRadius },
				uShift0: { value: -(PANEL.cols + 2) },
				uShift1: { value: -(PANEL.cols + 2) },
				uShift2: { value: -(PANEL.cols + 2) },
				uSplitRow0: { value: SPLIT_ROW_0 },
				uSplitRow1: { value: SPLIT_ROW_1 },
				uTextEdgeFadeCols: { value: 0 },
				uShiftLed: { value: 0 },
				uShiftFrac: { value: 0 },
				uWordmarkEdgeCol: { value: 0 },
				uArrowWindowStartCol: { value: SCROLL_FADE.ph2StartCol },
				uAccentPrev: { value: TRICOLOR_CHEVRON.colors[0].clone() },
				uAccentNext: { value: TRICOLOR_CHEVRON.colors[2].clone() },
				uAccentProgress: { value: 0 },
				uColor0: { value: TRICOLOR_CHEVRON.colors[0] },
				uColor1: { value: TRICOLOR_CHEVRON.colors[1] },
				uColor2: { value: TRICOLOR_CHEVRON.colors[2] },
			},
		});

		const geometry = buildPanelOverlayGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		// Above the chevrons (0.55), matching the Figma layer order
		this.mesh.renderOrder = 0.58;

		this.readyPromise = this.initFontAndBake();
	}

	private async initFontAndBake() {
		await loadLuminatorFont();

		if (this.disposed) return;

		this.cellData.fill(0);
		this.lineMaxCols = LINES.map((spec) =>
			bakeLuminatorLine(spec, this.cellData, PANEL),
		);
		this.cellsTexture.needsUpdate = true;
		this.ready = true;

		if (this.reducedMotion) {
			this.introShifts = [0, 0, 0];
			this.applyShifts();
			this.settled = true;
		}
		this.onUpdate?.();
	}

	// Strictly integer LED columns so lit dots step crisply across the physical grid
	private applyShifts(): boolean {
		const shifts = [
			this.introShifts[0] + this.scrollShifts[0],
			this.introShifts[1] + this.scrollShifts[1],
			this.introShifts[2] + this.scrollShifts[2],
		];
		if (shifts.every((s, i) => s === this.lastShifts[i])) return false;
		this.lastShifts = shifts;
		const uniforms = this.material.uniforms;
		uniforms.uShift0.value = shifts[0];
		uniforms.uShift1.value = shifts[1];
		uniforms.uShift2.value = shifts[2];
		return true;
	}

	start(now = performance.now()) {
		if (this.started || this.settled || this.disposed) return;
		this.started = true;
		this.elapsedMs = 0;
		this.lastNow = now;
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.mesh.geometry.dispose();
		this.mesh.geometry = buildPanelOverlayGeometry(
			sampler,
			radialThickness,
			faceHeight,
		);
	}

	get isAnimating(): boolean {
		return this.ready && this.started && !this.settled;
	}

	get arrowRevealCol(): number {
		return SCROLL_FADE.ph2StartCol - SCROLL_FADE.slideCols * this.scrollProgress;
	}

	get joinProgress(): number {
		return THREE.MathUtils.smoothstep(this.scrollProgress, 0, 0.03);
	}

	get showsArrows(): boolean {
		return this.arrowRevealCol < PANEL.cols;
	}

	setWordmarkClip(wordmarkEdgeCol: number, arrowWindowStartCol: number) {
		if (this.disposed) return;
		this.material.uniforms.uWordmarkEdgeCol.value = wordmarkEdgeCol;
		this.material.uniforms.uArrowWindowStartCol.value = arrowWindowStartCol;
	}

	setAccentTransition(
		prev: THREE.Vector3,
		next: THREE.Vector3,
		progress: number,
	) {
		if (this.disposed) return;
		(this.material.uniforms.uAccentPrev.value as THREE.Vector3).copy(prev);
		(this.material.uniforms.uAccentNext.value as THREE.Vector3).copy(next);
		this.material.uniforms.uAccentProgress.value = progress;
	}

	setScrollAngle(angle: number) {
		if (this.disposed) return;
		const p = THREE.MathUtils.smoothstep(
			angle,
			SCROLL_FADE.startRad,
			SCROLL_FADE.endRad,
		);
		const fadeIn = THREE.MathUtils.smoothstep(
			angle,
			SCROLL_FADE.startRad,
			SCROLL_FADE.fadeInEndRad,
		);
		this.scrollProgress = p;
		const whiteShift = Math.round(-SCROLL_FADE.whiteSlideCols * p);
		const accentShift = Math.round(-SCROLL_FADE.slideCols * p);
		this.scrollShifts = [whiteShift, accentShift, whiteShift];
		this.applyShifts();
		this.material.uniforms.uTextEdgeFadeCols.value =
			SCROLL_FADE.textEdgeFadeCols * fadeIn;
	}

	syncMarquee(clock: TricolorMarqueeClock) {
		this.material.uniforms.uShiftLed.value = clock.intCol;
		this.material.uniforms.uShiftFrac.value = clock.fracCol;
	}

	update(now: number): boolean {
		if (!this.ready || !this.started || this.settled || this.disposed)
			return false;

		const dt =
			this.lastNow > 0 ? Math.min(Math.max(0, now - this.lastNow), 33) : 0;
		this.lastNow = now;
		this.elapsedMs += dt;
		const elapsed = this.elapsedMs;
		const shifts = [0, 0, 0];
		let allDone = true;

		for (let i = 0; i < LINES.length; i++) {
			const { delayMs, durationMs } = LINES[i];
			const startOffset = -(this.lineMaxCols[i] + 2);

			let colShift: number;
			if (elapsed <= delayMs) {
				colShift = startOffset;
				allDone = false;
			} else if (elapsed >= delayMs + durationMs) {
				colShift = 0;
			} else {
				const p = (elapsed - delayMs) / durationMs;
				const eased = 1 - (1 - p) ** 3;
				colShift = Math.round(startOffset * (1 - eased));
				allDone = false;
			}

			shifts[i] = colShift;
		}

		this.introShifts = shifts;
		const changed = this.applyShifts();
		if (allDone) {
			this.settled = true;
		}
		return changed;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.cellsTexture.dispose();
	}
}
