import * as THREE from 'three';
import straightWordmarkSvg from '../assets/manitej-straight.svg?raw';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Morph states matching Figma 14:434 (full-front banner) -> Figma 41:3331 / 17:541 (compact badge)
const MORPH = {
	left: 8,
	top: 8,
	height: 184,
	radius: 8,
	startCardWidth: 1689,
	endCardWidth: 656,
	startWordmarkWidth: 845,
	endWordmarkWidth: 620,
	startWordmarkCenterX: 1689 * 0.5 + 1, // Figma 14:420: calc(50% + 1px)
	endWordmarkCenterX: 656 * 0.5, // Figma 41:3334: left-1/2
	holdMs: 200,
	colorMorphMs: 1400,
	shrinkStartMs: 830, // Overlap shrink with the dot morph so the full banner doesn't linger
	durationMs: 850,
	revealHeadlineAt: 0.22, // Start dot-matrix slide-in as the card edge sweeps across the headline
	revealChromeAt: 0.5, // Start the corner wordmark & section nav fade halfway through the shrink
} as const;

const SCROLL_EXTEND = {
	startRad: 0.08,
	endRad: 1.2,
	// The scroll-driven dot sweep runs on past full extension, so it's still going as the card turns out of view.
	dotEndRad: 1.45,
	cardWidth: MORPH.startCardWidth,
	wordmarkWidth: MORPH.startWordmarkWidth,
	wordmarkCenterX: MORPH.startWordmarkCenterX,
} as const;

const WAVE_CANVAS = {
	width: 860,
	height: 184,
	scale: 1.5,
} as const;

const WAVE_CONFIG = {
	amplitude: 28,
	period: 105,
	speed: 0.55,
} as const;

// Hovering a letter pushes it further along the wave, like the corner wordmark in index.astro: letters on the top
// half rise, letters on the bottom half drop, all by the same amount. (Slope or motion based pushes fight either the
// visible bend or the travelling wave; this just deepens the wave locally.) The direction is picked once on hover in
// and held, so every hover lifts the same however the moving wave shifts under the cursor; the spring only shows on
// hover in and out. Sizes are in the corner wordmark's 238px-wide px and scale with the wordmark.
const LETTER_HOVER = {
	referenceWidth: 238.014,
	liftPx: 4,
	// Picks the push direction from where the letter will be this far ahead, so a letter hovered near the midline
	// pushes the way it's heading rather than back across. At WAVE_CONFIG.speed, 1s covers letters within about half
	// the wave's amplitude of the midline.
	lookaheadS: 1,
	// Letters in that middle band push less: this fraction of liftPx on the midline, easing up to the full lift by
	// midBand (as a fraction of the wave's amplitude) and beyond.
	midLiftFrac: 0.3,
	midBand: 0.5,
	hitPadXPx: 4,
	hitPadYPx: 6,
	// Once hovered, a letter keeps the hover within this larger pad, so the wave sliding it about under a resting
	// cursor doesn't drop and re-catch the hover (each of which would replay the spring as a snap).
	stickyPadYPx: 16,
	// Roughly matches the corner wordmark's CSS overshoot.
	stiffness: 320,
	damping: 20,
} as const;

type LetterBox = { left: number; right: number; top: number; bottom: number };

// Bounds of each glyph path (absolute M/L/H/V/C/Z) in SVG units.
function pathBounds(d: string): LetterBox {
	const tokens = d.match(/[MLHVCZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
	const xs: number[] = [];
	const ys: number[] = [];
	let cmd = '';
	let x = 0;
	let y = 0;
	for (let i = 0; i < tokens.length; ) {
		if (/[A-Z]/.test(tokens[i])) cmd = tokens[i++];
		if (cmd === 'Z') continue;
		if (cmd === 'H') x = Number(tokens[i++]);
		else if (cmd === 'V') y = Number(tokens[i++]);
		else {
			// C's two control points bound the curve, so they count towards the box too.
			const pairs = cmd === 'C' ? 3 : 1;
			for (let k = 0; k < pairs; k++) {
				x = Number(tokens[i++]);
				y = Number(tokens[i++]);
				xs.push(x);
				ys.push(y);
			}
			continue;
		}
		xs.push(x);
		ys.push(y);
	}
	return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

// Color cycle from Figma 0:1 palette (#ffffff, C2 #eb8996, C1 #f8bdaf, C3 #4f7995)
// Ink colors match Figma mix-blend-overlay of #000000 on each colored card (exact 17:525 match)
const toRgbVec = (hex: number) =>
	new THREE.Vector3(
		((hex >> 16) & 255) / 255,
		((hex >> 8) & 255) / 255,
		(hex & 255) / 255,
	);

const INTRO_WHITE = {
	bg: toRgbVec(0xffffff),
	ink: toRgbVec(0x000000),
} as const;

const PALETTE = [
	{ bg: toRgbVec(0xeb8996), ink: toRgbVec(0xd7132d) }, // C2 Pink (17:510 -> 17:525)
	{ bg: toRgbVec(0xf8bdaf), ink: toRgbVec(0xf17b5f) }, // C1 Peach
	{ bg: toRgbVec(0x4f7995), ink: toRgbVec(0x00002b) }, // C3 Slate Blue
] as const;
export { PALETTE as WORDMARK_PALETTE };

const DOT_CYCLE = {
	pitchPx: 33, // ~20 cols x 5.6 rows across 656x184 (matches Figma 17:510)
	holdMs: 2400,
	morphMs: 1350,
} as const;

// The sweep's stagger across the card (x, y) and the progress scale that lets the last cell finish at progress 1.
const DOT_STAGGER = { x: 0.42, y: 0.14 } as const;
// Extending the compact card stretches the old color out to the full card, so the sweep is laid out at the compact
// card's px scale and carries on across the uncovered area (and keeps going a little after the card is full). Dots shrink out of sight before their cell's morph quite
// completes, so the far end is only 90% through at full extension: its dots fade out with the last of the scroll rather
// than vanishing early, and what's left when the color commits is too small to see.
const EXTEND_SWEEP_SPAN =
	0.9 + DOT_STAGGER.x * (MORPH.startCardWidth / MORPH.endCardWidth) + DOT_STAGGER.y;
// Retracting lays the sweep out at the full card's px scale, so cells keep their stagger as the card shrinks under them
// (laid out across the shrinking card, they'd slide back in the sweep and their dots would regrow). The span brings the
// compact card's far end to the same 90% as the card settles.
const RETRACT_SWEEP_SPAN =
	0.9 + DOT_STAGGER.x * (MORPH.endCardWidth / MORPH.startCardWidth) + DOT_STAGGER.y;
const AUTO_SWEEP_SPAN = 1 + DOT_STAGGER.x + DOT_STAGGER.y;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform sampler2D uWaveMap;
uniform vec2 uMaxSize;
uniform vec2 uWaveCanvasSize;
uniform float uBaseWordmarkWidth;
uniform float uWavePhase;
uniform vec2 uWaveShape;
uniform float uCardWidth;
uniform float uRadius;
uniform float uWordmarkCenterX;
uniform float uWordmarkWidth;
uniform float uDotPitch;
uniform float uDotProgress;
uniform float uDotStaggerWidth;
uniform float uDotSpan;
uniform vec3 uPrevBg;
uniform vec3 uPrevInk;
uniform vec3 uNextBg;
uniform vec3 uNextInk;
uniform float uLetterEdges[LETTER_COUNT + 1];
uniform float uLetterLift[LETTER_COUNT];
varying vec2 vUv;

void main() {
	// Top-down local pixels inside the 1689x184 morph box
	vec2 px = vec2(vUv.x * uMaxSize.x, (1.0 - vUv.y) * uMaxSize.y);

	// Exact rounded-rect SDF for the morphing card [0..uCardWidth] x [0..184]
	vec2 cardHalf = vec2(uCardWidth * 0.5, uMaxSize.y * 0.5);
	vec2 q = abs(px - cardHalf) - (cardHalf - uRadius);
	float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
	float aa = max(fwidth(dist), 0.5);
	float cardAlpha = 1.0 - smoothstep(-aa, aa, dist);
	if (cardAlpha < 0.01) discard;

	// Scaling morphing dots (Figma 17:510 -> 17:525):
	// Previous color dots shrink across a diagonal wave to reveal the next solid color
	float oldMask = 1.0;
	if (uDotProgress > 0.0001) {
		vec2 cellCoord = px / uDotPitch;
		vec2 cellLocal = fract(cellCoord) - 0.5;
		vec2 cellCenterPx = (floor(cellCoord) + 0.5) * uDotPitch;
		// uDotStaggerWidth 0 lays the sweep across the card as it is now; otherwise across that fixed px width.
		float staggerWidth = uDotStaggerWidth > 0.0 ? uDotStaggerWidth : uCardWidth;
		float stagger =
			clamp(cellCenterPx.x, 0.0, uCardWidth) / max(1.0, staggerWidth) * DOT_STAGGER_X +
			clamp(cellCenterPx.y / uMaxSize.y, 0.0, 1.0) * DOT_STAGGER_Y;
		float localP = clamp(uDotProgress * uDotSpan - stagger, 0.0, 1.0);
		float easedP = localP * localP * (3.0 - 2.0 * localP);
		float r = 0.74 * (1.0 - easedP);
		float dotDist = length(cellLocal);
		float dotAa = max(fwidth(dotDist) * 0.85, 0.015);
		oldMask = 1.0 - smoothstep(r - dotAa, r + dotAa, dotDist);
	}

	vec3 bgColor = mix(uNextBg, uPrevBg, oldMask);
	vec3 inkColor = mix(uNextInk, uPrevInk, oldMask);

	// Uniformly scale & center the live wavy wordmark inside the morphing card
	float s = uWordmarkWidth / uBaseWordmarkWidth;
	vec2 wmLocal = (px - vec2(uWordmarkCenterX, uMaxSize.y * 0.5)) / s;
	// Invert the vertical displacement to sample the original glyph mask.
	float waveX = wmLocal.x + 0.5 * uBaseWordmarkWidth;
	wmLocal.y -= uWaveShape.x * sin(waveX / uWaveShape.y - uWavePhase);
	// Hovered letters' extra push along the wave (displacement is vertical, so x still picks the letter).
	for (int i = 0; i < LETTER_COUNT; i++) {
		if (wmLocal.x >= uLetterEdges[i] && wmLocal.x < uLetterEdges[i + 1]) wmLocal.y -= uLetterLift[i];
	}
	vec2 wmUv = vec2(
		wmLocal.x / uWaveCanvasSize.x + 0.5,
		0.5 - wmLocal.y / uWaveCanvasSize.y
	);

	float ink = 0.0;
	if (wmUv.x >= 0.0 && wmUv.x <= 1.0 && wmUv.y >= 0.0 && wmUv.y <= 1.0) {
		ink = texture2D(uWaveMap, wmUv).a;
	}

	gl_FragColor = vec4(mix(bgColor, inkColor, ink), cardAlpha);
}
`;

function buildMorphOverlayGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = MORPH.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(MORPH.left + MORPH.startCardWidth) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (MORPH.startCardWidth * worldPerPx);
	const subdivisions = 128;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		// Sits slightly in front of HeadlineDotMatrixOverlay (halfA + 0.0022) so the retracting card cleanly uncovers it
		const surfaceOffset = halfA + 0.0028;

		const yTop = halfB - (MORPH.top / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB - ((MORPH.top + MORPH.height) / RIBBON_HEIGHT_PX) * faceHeight;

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

export class WordmarkWaveOverlay {
	readonly mesh: THREE.Mesh;
	readonly readyPromise: Promise<void>;
	private readonly texture: THREE.CanvasTexture;
	private readonly material: THREE.ShaderMaterial;
	private readonly frameIntervalMs = 1000 / 30;
	private readonly reducedMotion: boolean;
	private readonly onMorphReveal?: (now: number) => void;
	private readonly onMorphDone?: (now: number) => void;
	private readonly onMorphMidway?: (now: number) => void;
	private disposed = false;
	private waveTime = 0;
	private nextWaveFrame = 0;
	private lastWaveRenderTime = -Infinity;
	private morphElapsedMs = 0;
	private lastMorphNow = -Infinity;
	private morphShrinkEased = 0;
	private scrollExtend = 0;
	private scrollTravel = 0;
	private introColorDone = false;
	private morphDone = false;
	private revealFired = false;
	private midwayFired = false;
	private doneFired = false;
	private colorIdx = 0;
	private readonly colorState = {
		prev: PALETTE[0].bg.clone(),
		next: PALETTE[1].bg.clone(),
		progress: 0,
	};
	private dotPhase: 'hold' | 'morph' = 'hold';
	private dotTimerMs = 0;
	private scrollDrivingDots = false;
	// Where the current scroll-driven morph picked up: the travel it started at, the end it is heading to, and the
	// dot progress the auto loop had reached (and that progress on the scroll sweep's scale), so taking over mid-morph
	// never snaps the dots or the headline accent back.
	private scrollDotStart = 0;
	private scrollDotTarget = 1;
	private scrollDotBase = 0;
	private scrollDotSweepBase = 0;
	private scrollDotSweep = false;
	private lastDotNow = -Infinity;
	// Letter boxes in the wordmark's centred base px (y down), plus hit columns that meet halfway between letters.
	private readonly letterBoxes: LetterBox[] = [];
	private readonly letterEdges: number[] = [];
	private readonly letterLift: number[] = [];
	private readonly letterVelocity: number[] = [];
	private hoveredLetter = -1;
	// +1 pushes the hovered letter down, -1 up; fixed for the length of the hover.
	private hoverDirection = 1;
	private hoverScale = 1;
	private lastLetterNow = -Infinity;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();

	constructor(
		_renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onMorphReveal?: (now: number) => void,
		onMorphDone?: (now: number) => void,
		onMorphMidway?: (now: number) => void,
	) {
		this.onMorphReveal = onMorphReveal;
		this.onMorphDone = onMorphDone;
		this.onMorphMidway = onMorphMidway;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		const svg = new DOMParser().parseFromString(straightWordmarkSvg, 'image/svg+xml');
		const [, , svgWidth, svgHeight] = svg.documentElement
			.getAttribute('viewBox')!.trim().split(/\s+/).map(Number);
		const fit = MORPH.startWordmarkWidth / svgWidth;
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(WAVE_CANVAS.width * WAVE_CANVAS.scale);
		canvas.height = Math.round(WAVE_CANVAS.height * WAVE_CANVAS.scale);
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.scale(WAVE_CANVAS.scale, WAVE_CANVAS.scale);
			ctx.translate(
				(WAVE_CANVAS.width - MORPH.startWordmarkWidth) / 2,
				(WAVE_CANVAS.height - svgHeight * fit) / 2,
			);
			ctx.scale(fit, fit);
			for (const path of svg.querySelectorAll('path')) {
				ctx.fill(new Path2D(path.getAttribute('d') ?? ''));
			}
		}

		for (const path of svg.querySelectorAll('path')) {
			const b = pathBounds(path.getAttribute('d') ?? '');
			const toX = (v: number) => v * fit - MORPH.startWordmarkWidth / 2;
			const toY = (v: number) => (v - svgHeight / 2) * fit;
			this.letterBoxes.push({ left: toX(b.left), right: toX(b.right), top: toY(b.top), bottom: toY(b.bottom) });
			this.letterLift.push(0);
			this.letterVelocity.push(0);
		}
		const hoverScale = MORPH.startWordmarkWidth / LETTER_HOVER.referenceWidth;
		const boxes = this.letterBoxes;
		this.letterEdges.push(boxes[0].left - LETTER_HOVER.hitPadXPx * hoverScale);
		for (let i = 1; i < boxes.length; i++) {
			this.letterEdges.push((boxes[i - 1].right + boxes[i].left) / 2);
		}
		this.letterEdges.push(boxes[boxes.length - 1].right + LETTER_HOVER.hitPadXPx * hoverScale);

		this.texture = new THREE.CanvasTexture(canvas);
		this.texture.generateMipmaps = false;
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.magFilter = THREE.LinearFilter;
		this.texture.wrapS = THREE.ClampToEdgeWrapping;
		this.texture.wrapT = THREE.ClampToEdgeWrapping;

		const initCardW = this.reducedMotion
			? MORPH.endCardWidth
			: MORPH.startCardWidth;
		const initWmW = this.reducedMotion
			? MORPH.endWordmarkWidth
			: MORPH.startWordmarkWidth;
		const initWmCX = this.reducedMotion
			? MORPH.endWordmarkCenterX
			: MORPH.startWordmarkCenterX;
		if (this.reducedMotion) {
			this.introColorDone = true;
			this.morphDone = true;
			this.morphShrinkEased = 1;
		}
		const initPrev = this.reducedMotion ? PALETTE[0] : INTRO_WHITE;
		const initNext = this.reducedMotion ? PALETTE[1] : PALETTE[0];

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			defines: {
				LETTER_COUNT: this.letterBoxes.length,
				DOT_STAGGER_X: DOT_STAGGER.x.toFixed(4),
				DOT_STAGGER_Y: DOT_STAGGER.y.toFixed(4),
			},
			transparent: true,
			depthWrite: false,
			uniforms: {
				uWaveMap: { value: this.texture },
				uWavePhase: { value: 0 },
				uWaveShape: {
					value: new THREE.Vector2(WAVE_CONFIG.amplitude * fit, WAVE_CONFIG.period * fit),
				},
				uMaxSize: {
					value: new THREE.Vector2(MORPH.startCardWidth, MORPH.height),
				},
				uWaveCanvasSize: {
					value: new THREE.Vector2(WAVE_CANVAS.width, WAVE_CANVAS.height),
				},
				uBaseWordmarkWidth: { value: MORPH.startWordmarkWidth },
				uCardWidth: { value: initCardW },
				uRadius: { value: MORPH.radius },
				uWordmarkCenterX: { value: initWmCX },
				uWordmarkWidth: { value: initWmW },
				uDotPitch: { value: DOT_CYCLE.pitchPx },
				uDotProgress: { value: 0 },
				uDotStaggerWidth: { value: 0 },
				uDotSpan: { value: AUTO_SWEEP_SPAN },
				uPrevBg: { value: initPrev.bg.clone() },
				uPrevInk: { value: initPrev.ink.clone() },
				uNextBg: { value: initNext.bg.clone() },
				uNextInk: { value: initNext.ink.clone() },
				uLetterEdges: { value: this.letterEdges },
				uLetterLift: { value: this.letterLift },
			},
		});

		const geometry = buildMorphOverlayGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.6;

		this.readyPromise = Promise.resolve();
	}

	needsAnimation(visible: boolean): boolean {
		return (
			!this.morphDone ||
			!this.revealFired ||
			(visible && !this.reducedMotion) ||
			this.letterLift.some((v, i) => v !== this.letterTarget(i))
		);
	}

	// Wave displacement (base px, y down) at a wordmark-local x, as the shader draws it.
	private waveOffsetAt(x: number, aheadS = 0): number {
		const u = this.material.uniforms;
		const shape = u.uWaveShape.value as THREE.Vector2;
		const phase = (u.uWavePhase.value as number) + (this.reducedMotion ? 0 : aheadS * WAVE_CONFIG.speed);
		return shape.x * Math.sin((x + 0.5 * MORPH.startWordmarkWidth) / shape.y - phase);
	}

	private letterTarget(i: number): number {
		if (i !== this.hoveredLetter) return 0;
		return (
			this.hoverDirection *
			this.hoverScale *
			LETTER_HOVER.liftPx *
			(MORPH.startWordmarkWidth / LETTER_HOVER.referenceWidth)
		);
	}

	/** Picks the letter under the pointer (padded box, like the corner wordmark's hit rects). */
	hover(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]): boolean {
		const letter = this.pickLetter(clientX, clientY, canvas, camera, occluders);
		if (letter >= 0 && letter !== this.hoveredLetter) {
			const box = this.letterBoxes[letter];
			const x = (box.left + box.right) / 2;
			this.hoverDirection = this.waveOffsetAt(x, LETTER_HOVER.lookaheadS) < 0 ? -1 : 1;
			const amplitude = (this.material.uniforms.uWaveShape.value as THREE.Vector2).x;
			const fromMid = THREE.MathUtils.smoothstep(Math.abs(this.waveOffsetAt(x)) / amplitude, 0, LETTER_HOVER.midBand);
			this.hoverScale = THREE.MathUtils.lerp(LETTER_HOVER.midLiftFrac, 1, fromMid);
		}
		this.hoveredLetter = letter;
		return letter >= 0;
	}


	clearHover() {
		this.hoveredLetter = -1;
	}

	private pickLetter(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]): number {
		if (!this.morphDone || this.disposed) return -1;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return -1;
		this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
		this.raycaster.setFromCamera(this.pointer, camera);
		const [hit] = this.raycaster.intersectObject(this.mesh);
		if (!hit?.uv) return -1;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return -1;

		const u = this.material.uniforms;
		const px = hit.uv.x * MORPH.startCardWidth;
		const py = (1 - hit.uv.y) * MORPH.height;
		if (px > (u.uCardWidth.value as number)) return -1;
		const s = (u.uWordmarkWidth.value as number) / MORPH.startWordmarkWidth;
		const x = (px - (u.uWordmarkCenterX.value as number)) / s;
		// Unlifted (but wave-displaced) letter box, so the hover push itself never moves a letter off the cursor.
		const y = (py - MORPH.height * 0.5) / s - this.waveOffsetAt(x);
		const pad = LETTER_HOVER.hitPadYPx * (MORPH.startWordmarkWidth / LETTER_HOVER.referenceWidth);
		const stickyPad = LETTER_HOVER.stickyPadYPx * (MORPH.startWordmarkWidth / LETTER_HOVER.referenceWidth);
		for (let i = 0; i < this.letterBoxes.length; i++) {
			if (x < this.letterEdges[i] || x >= this.letterEdges[i + 1]) continue;
			const box = this.letterBoxes[i];
			const p = i === this.hoveredLetter ? stickyPad : pad;
			return y >= box.top - p && y <= box.bottom + p ? i : -1;
		}
		return -1;
	}

	// Springs each letter towards its hover lift; reduced motion snaps straight there.
	private updateLetters(now: number): boolean {
		const dt = this.lastLetterNow >= 0 ? Math.min(Math.max(0, now - this.lastLetterNow), 33) / 1000 : 0;
		this.lastLetterNow = now;
		let dirty = false;
		for (let i = 0; i < this.letterLift.length; i++) {
			const target = this.letterTarget(i);
			let lift = this.letterLift[i];
			let vel = this.letterVelocity[i];
			if (lift === target && vel === 0) continue;
			if (this.reducedMotion) {
				lift = target;
				vel = 0;
			} else {
				// Fixed substeps keep the spring stable on slow frames.
				const steps = Math.ceil(dt / (1 / 240));
				const h = steps ? dt / steps : 0;
				for (let k = 0; k < steps; k++) {
					vel += (LETTER_HOVER.stiffness * (target - lift) - LETTER_HOVER.damping * vel) * h;
					lift += vel * h;
				}
				if (Math.abs(target - lift) < 0.01 && Math.abs(vel) < 0.1) {
					lift = target;
					vel = 0;
				}
			}
			this.letterLift[i] = lift;
			this.letterVelocity[i] = vel;
			dirty = true;
		}
		return dirty;
	}

	get cardRightPx(): number {
		return MORPH.left + (this.material.uniforms.uCardWidth.value as number);
	}

	get colorTransition() {
		return this.colorState;
	}

	/**
	 * Active palette index for syncing external visuals to PH1's wordmark animation:
	 * -1 during the initial white intro hold, then 0 (Pink) -> 1 (Peach) -> 2 (Slate Blue).
	 */
	get activePaletteIndex(): number {
		const progress = this.material.uniforms.uDotProgress.value as number;
		if (!this.introColorDone) {
			return progress > 0.001 ? 0 : -1;
		}
		if (!this.scrollDrivingDots && this.dotPhase === 'morph' && progress > 0.001) {
			return (this.colorIdx + 1) % PALETTE.length;
		}
		if (progress > 0.08) {
			return (this.colorIdx + 1) % PALETTE.length;
		}
		return this.colorIdx;
	}

	private applyLayout() {
		const targetCardWidth = THREE.MathUtils.lerp(
			MORPH.endCardWidth,
			SCROLL_EXTEND.cardWidth,
			this.scrollExtend,
		);
		const targetWordmarkWidth = THREE.MathUtils.lerp(
			MORPH.endWordmarkWidth,
			SCROLL_EXTEND.wordmarkWidth,
			this.scrollExtend,
		);
		const targetWordmarkCenterX = THREE.MathUtils.lerp(
			MORPH.endWordmarkCenterX,
			SCROLL_EXTEND.wordmarkCenterX,
			this.scrollExtend,
		);
		const eased = this.morphDone ? 1 : this.morphShrinkEased;
		this.material.uniforms.uCardWidth.value = THREE.MathUtils.lerp(
			MORPH.startCardWidth,
			targetCardWidth,
			eased,
		);
		this.material.uniforms.uWordmarkWidth.value = THREE.MathUtils.lerp(
			MORPH.startWordmarkWidth,
			targetWordmarkWidth,
			eased,
		);
		this.material.uniforms.uWordmarkCenterX.value = THREE.MathUtils.lerp(
			MORPH.startWordmarkCenterX,
			targetWordmarkCenterX,
			eased,
		);
	}

	private setDotColors(idx: number, progress: number, accentProgress = progress) {
		const nextIdx = (idx + 1) % PALETTE.length;
		const u = this.material.uniforms;
		u.uPrevBg.value.copy(PALETTE[idx].bg);
		u.uPrevInk.value.copy(PALETTE[idx].ink);
		u.uNextBg.value.copy(PALETTE[nextIdx].bg);
		u.uNextInk.value.copy(PALETTE[nextIdx].ink);
		u.uDotProgress.value = progress;
		this.colorState.prev.copy(PALETTE[idx].bg);
		this.colorState.next.copy(PALETTE[nextIdx].bg);
		this.colorState.progress = accentProgress;
	}

	// While the wordmark extends/retracts, the dot morph is scrubbed by that same motion (faster scroll = faster morph).
	// Travel is linear in scroll angle (out to SCROLL_EXTEND.dotEndRad), not the eased card width, so the sweep keeps
	// moving out to the card's far end instead of finishing while the card is still easing into place. Reaching the end
	// of travel commits the new color; coming
	// back to where it started hands the morph back to the auto loop at the progress it left off.
	// Extending from the compact card switches to the extend sweep, and retracting from the full card to the retract
	// sweep. Each lays out exactly like the auto sweep at the width it starts from, so only the progress scale differs,
	// and converting the picked-up progress between the two keeps every dot in place. The headline accent keeps the
	// auto-scale progress, so it carries on from where it was too.
	private driveDotsFromScroll(prevTravel: number, travel: number) {
		if (!this.morphDone || this.reducedMotion) return;
		if (travel > 0 && travel < 1) {
			if (!this.scrollDrivingDots) {
				this.scrollDrivingDots = true;
				this.scrollDotStart = prevTravel;
				this.scrollDotTarget = travel > prevTravel ? 1 : 0;
				this.scrollDotBase = this.dotPhase === 'morph' ? (this.material.uniforms.uDotProgress.value as number) : 0;
				this.scrollDotSweepBase = this.scrollDotBase;
				this.scrollDotSweep = this.scrollDotStart === 1 - this.scrollDotTarget;
				if (this.scrollDotSweep) {
					const extending = this.scrollDotTarget === 1;
					// A retract picking up late in a morph widens its span so the converted progress stays within 1.
					const span = extending
						? EXTEND_SWEEP_SPAN
						: Math.max(RETRACT_SWEEP_SPAN, AUTO_SWEEP_SPAN * this.scrollDotBase);
					this.setSweep(extending ? MORPH.endCardWidth : MORPH.startCardWidth, span);
					this.scrollDotSweepBase *= AUTO_SWEEP_SPAN / span;
				}
			}
			const t = THREE.MathUtils.clamp(
				(travel - this.scrollDotStart) / (this.scrollDotTarget - this.scrollDotStart),
				0,
				1,
			);
			this.setDotColors(
				this.colorIdx,
				THREE.MathUtils.lerp(this.scrollDotSweepBase, 1, t),
				THREE.MathUtils.lerp(this.scrollDotBase, 1, t),
			);
		} else if (this.scrollDrivingDots) {
			this.scrollDrivingDots = false;
			this.lastDotNow = -Infinity;
			if (this.scrollDotSweep) this.setSweep(0, AUTO_SWEEP_SPAN);
			if (travel === this.scrollDotTarget) {
				this.colorIdx = (this.colorIdx + 1) % PALETTE.length;
				this.setDotColors(this.colorIdx, 0);
				this.dotTimerMs = 0;
				this.dotPhase = 'hold';
			} else {
				// Back where it started: the progress is scrollDotBase again, so the auto morph carries on from there.
				this.setDotColors(this.colorIdx, this.scrollDotBase);
				this.dotPhase = this.scrollDotBase > 0 ? 'morph' : 'hold';
				this.dotTimerMs = this.scrollDotBase * DOT_CYCLE.morphMs;
			}
		}
	}

	private setSweep(staggerWidth: number, span: number) {
		this.material.uniforms.uDotStaggerWidth.value = staggerWidth;
		this.material.uniforms.uDotSpan.value = span;
	}

	setScrollAngle(angle: number) {
		if (this.disposed) return;
		const nextExtend = THREE.MathUtils.smoothstep(
			angle,
			SCROLL_EXTEND.startRad,
			SCROLL_EXTEND.endRad,
		);
		const nextTravel = THREE.MathUtils.clamp(
			(angle - SCROLL_EXTEND.startRad) / (SCROLL_EXTEND.dotEndRad - SCROLL_EXTEND.startRad),
			0,
			1,
		);
		if (nextExtend !== this.scrollExtend) {
			this.scrollExtend = nextExtend;
			this.applyLayout();
		}
		if (nextTravel === this.scrollTravel) return;
		const prevTravel = this.scrollTravel;
		this.scrollTravel = nextTravel;
		this.driveDotsFromScroll(prevTravel, nextTravel);
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.mesh.geometry.dispose();
		this.mesh.geometry = buildMorphOverlayGeometry(
			sampler,
			radialThickness,
			faceHeight,
		);
	}

	update(now: number, visible = true): boolean {
		if (this.disposed) return false;
		let dirty = false;

		// 1. Two-stage intro:
		//    (a) Full-width white banner dot-morphs to red/pink C2 (PALETTE[0] -> PALETTE[1])
		//    (b) Red banner then scales down from 1689px -> 656px, revealing the headline & scroll hint
		if (!this.morphDone) {
			const dt =
				this.lastMorphNow >= 0
					? Math.min(Math.max(0, now - this.lastMorphNow), 33)
					: 0;
			this.lastMorphNow = now;
			this.morphElapsedMs += dt;

			if (this.morphElapsedMs >= MORPH.holdMs && !this.introColorDone) {
				const colorP = THREE.MathUtils.clamp(
					(this.morphElapsedMs - MORPH.holdMs) / MORPH.colorMorphMs,
					0,
					1,
				);
				this.material.uniforms.uDotProgress.value = colorP;
				dirty = true;

				if (colorP >= 1) {
					this.introColorDone = true;
					this.colorIdx = 0;
					const nextIdx = (this.colorIdx + 1) % PALETTE.length;
					this.material.uniforms.uPrevBg.value.copy(PALETTE[this.colorIdx].bg);
					this.material.uniforms.uPrevInk.value.copy(PALETTE[this.colorIdx].ink);
					this.material.uniforms.uNextBg.value.copy(PALETTE[nextIdx].bg);
					this.material.uniforms.uNextInk.value.copy(PALETTE[nextIdx].ink);
					this.material.uniforms.uDotProgress.value = 0;
					this.colorState.prev.copy(PALETTE[this.colorIdx].bg);
					this.colorState.next.copy(PALETTE[nextIdx].bg);
					this.colorState.progress = 0;
				}
			}

			if (this.morphElapsedMs >= MORPH.shrinkStartMs) {
				const rawP = THREE.MathUtils.clamp(
					(this.morphElapsedMs - MORPH.shrinkStartMs) / MORPH.durationMs,
					0,
					1,
				);
				// Smooth cubic ease-in-out
				this.morphShrinkEased =
					rawP < 0.5 ? 4 * rawP * rawP * rawP : 1 - (-2 * rawP + 2) ** 3 * 0.5;
				this.applyLayout();
				dirty = true;

				if (!this.revealFired && rawP >= MORPH.revealHeadlineAt) {
					this.revealFired = true;
					this.onMorphReveal?.(now);
				}
				if (!this.midwayFired && rawP >= MORPH.revealChromeAt) {
					this.midwayFired = true;
					this.onMorphMidway?.(now);
				}
				if (rawP >= 1 && this.introColorDone) {
					this.morphDone = true;
					this.dotTimerMs = 0;
					this.dotPhase = 'hold';
					if (!this.doneFired) {
						this.doneFired = true;
						this.onMorphDone?.(now);
					}
				}
			}
		} else {
			if (!this.revealFired) {
				this.revealFired = true;
				this.onMorphReveal?.(now);
			}
			if (!this.midwayFired) {
				this.midwayFired = true;
				this.onMorphMidway?.(now);
			}
			if (!this.doneFired) {
				this.doneFired = true;
				this.onMorphDone?.(now);
			}
		}

		// 2. Scaling morphing dot color cycle (Figma 17:510 -> 17:525) after banner morph finishes
		if (this.morphDone && !this.reducedMotion && !this.scrollDrivingDots) {
			if (!visible) {
				this.lastDotNow = -Infinity;
			} else {
				const dt =
					this.lastDotNow >= 0
						? Math.min(Math.max(0, now - this.lastDotNow), 33)
						: 0;
				this.lastDotNow = now;
				this.dotTimerMs += dt;

				if (this.dotPhase === 'hold') {
					if (this.dotTimerMs >= DOT_CYCLE.holdMs) {
						this.dotTimerMs = 0;
						this.dotPhase = 'morph';
					}
				} else if (this.dotPhase === 'morph') {
					const p = THREE.MathUtils.clamp(
						this.dotTimerMs / DOT_CYCLE.morphMs,
						0,
						1,
					);
					this.material.uniforms.uDotProgress.value = p;
					this.colorState.progress = p;
					dirty = true;

					if (p >= 1) {
						this.colorIdx = (this.colorIdx + 1) % PALETTE.length;
						const nextIdx = (this.colorIdx + 1) % PALETTE.length;
						this.material.uniforms.uPrevBg.value.copy(
							PALETTE[this.colorIdx].bg,
						);
						this.material.uniforms.uPrevInk.value.copy(
							PALETTE[this.colorIdx].ink,
						);
						this.material.uniforms.uNextBg.value.copy(PALETTE[nextIdx].bg);
						this.material.uniforms.uNextInk.value.copy(PALETTE[nextIdx].ink);
						this.material.uniforms.uDotProgress.value = 0;
						this.colorState.prev.copy(PALETTE[this.colorIdx].bg);
						this.colorState.next.copy(PALETTE[nextIdx].bg);
						this.colorState.progress = 0;
						this.dotTimerMs = 0;
						this.dotPhase = 'hold';
					}
				}
			}
		}

		if (this.updateLetters(now)) dirty = true;

		// 3. Ambient 30fps wave morph (clamped dt so pausing/scrolling never snaps)
		if (!visible) {
			this.lastWaveRenderTime = -Infinity;
			return dirty;
		}
		if (this.reducedMotion) return dirty;
		if (this.lastWaveRenderTime < 0) {
			this.lastWaveRenderTime = now;
			this.nextWaveFrame = now + this.frameIntervalMs;
			return dirty;
		}
		const waveElapsed = now - this.lastWaveRenderTime;
		// Keep a fixed cadence across rounded display timestamps and missed frames.
		if (now + 0.5 >= this.nextWaveFrame) {
			const intervals = 1 + Math.floor((now + 0.5 - this.nextWaveFrame) / this.frameIntervalMs);
			this.nextWaveFrame += intervals * this.frameIntervalMs;
			this.lastWaveRenderTime = now;
			this.waveTime += Math.min(waveElapsed, 50) / 1000;
			this.material.uniforms.uWavePhase.value = this.waveTime * WAVE_CONFIG.speed;
			dirty = true;
		}
		return dirty;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.texture.dispose();
	}
}
