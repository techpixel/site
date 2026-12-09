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
} as const;

const SCROLL_EXTEND = {
	startRad: 0.08,
	endRad: 1.2,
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

const DOT_CYCLE = {
	pitchPx: 33, // ~20 cols x 5.6 rows across 656x184 (matches Figma 17:510)
	holdMs: 2400,
	morphMs: 1350,
} as const;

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
uniform vec3 uPrevBg;
uniform vec3 uPrevInk;
uniform vec3 uNextBg;
uniform vec3 uNextInk;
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
		float stagger =
			clamp(cellCenterPx.x / max(1.0, uCardWidth), 0.0, 1.0) * 0.42 +
			clamp(cellCenterPx.y / uMaxSize.y, 0.0, 1.0) * 0.14;
		float localP = clamp(uDotProgress * 1.56 - stagger, 0.0, 1.0);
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
	private disposed = false;
	private waveTime = 0;
	private nextWaveFrame = 0;
	private lastWaveRenderTime = -Infinity;
	private morphElapsedMs = 0;
	private lastMorphNow = -Infinity;
	private morphShrinkEased = 0;
	private scrollExtend = 0;
	private introColorDone = false;
	private morphDone = false;
	private revealFired = false;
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
	private scrollDotAnchor = 0;
	private lastDotNow = -Infinity;

	constructor(
		_renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onMorphReveal?: (now: number) => void,
		onMorphDone?: (now: number) => void,
	) {
		this.onMorphReveal = onMorphReveal;
		this.onMorphDone = onMorphDone;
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
				uPrevBg: { value: initPrev.bg.clone() },
				uPrevInk: { value: initPrev.ink.clone() },
				uNextBg: { value: initNext.bg.clone() },
				uNextInk: { value: initNext.ink.clone() },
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
		return !this.morphDone || !this.revealFired || (visible && !this.reducedMotion);
	}

	get cardRightPx(): number {
		return MORPH.left + (this.material.uniforms.uCardWidth.value as number);
	}

	get colorTransition() {
		return this.colorState;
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

	private setDotColors(idx: number, progress: number) {
		const nextIdx = (idx + 1) % PALETTE.length;
		const u = this.material.uniforms;
		u.uPrevBg.value.copy(PALETTE[idx].bg);
		u.uPrevInk.value.copy(PALETTE[idx].ink);
		u.uNextBg.value.copy(PALETTE[nextIdx].bg);
		u.uNextInk.value.copy(PALETTE[nextIdx].ink);
		u.uDotProgress.value = progress;
		this.colorState.prev.copy(PALETTE[idx].bg);
		this.colorState.next.copy(PALETTE[nextIdx].bg);
		this.colorState.progress = progress;
	}

	// While the wordmark extends/retracts, the dot morph is scrubbed by that same motion (faster scroll = faster morph).
	// Reaching the opposite end commits the new color; returning to the start end cancels it. The auto loop resumes after.
	private driveDotsFromScroll(prevExtend: number, extend: number) {
		if (!this.morphDone || this.reducedMotion) return;
		if (extend > 0 && extend < 1) {
			if (!this.scrollDrivingDots) {
				this.scrollDrivingDots = true;
				this.scrollDotAnchor = prevExtend >= 0.5 ? 1 : 0;
			}
			this.setDotColors(this.colorIdx, Math.abs(extend - this.scrollDotAnchor));
		} else if (this.scrollDrivingDots) {
			this.scrollDrivingDots = false;
			if (extend === 1 - this.scrollDotAnchor) {
				this.colorIdx = (this.colorIdx + 1) % PALETTE.length;
			}
			this.setDotColors(this.colorIdx, 0);
			this.dotTimerMs = 0;
			this.dotPhase = 'hold';
			this.lastDotNow = -Infinity;
		}
	}

	setScrollAngle(angle: number) {
		if (this.disposed) return;
		const nextExtend = THREE.MathUtils.smoothstep(
			angle,
			SCROLL_EXTEND.startRad,
			SCROLL_EXTEND.endRad,
		);
		if (nextExtend === this.scrollExtend) return;
		const prevExtend = this.scrollExtend;
		this.scrollExtend = nextExtend;
		this.applyLayout();
		this.driveDotsFromScroll(prevExtend, nextExtend);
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
