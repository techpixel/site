import * as THREE from 'three';
import {
	computePortalBgParallax,
	createHorizonsMaskUniforms,
	HORIZONS_MOSAIC_MASK_GLSL,
	isPortalMaskInView,
	type HorizonsMaskUniforms,
} from './horizons-mask';
import {
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Immediately after the PH2 social links.
// - Figma 19:1072 ("PJ1"): 878x184 rounded-rect Hack Club Horizons banner on the spiral
// - Figma 44:4550 ("Effect"): morphs into a flat screen-parallel organic mosaic portal + flat Horizons artwork
//   over the spiral wireframe as PJ1 rotates into front-center view
// - Animations from hackclub/horizons (BG.svelte 40s diagonal checker slide + Stripes.svelte staggered sweep)
export const PJ1_LEFT_PX = PH2_SECTION_PX.right;
export const PJ1_WIDTH_PX = 894;
const PROJECT_URL = 'https://hack.club/horizons';

// Curved rounded-rect Horizons banner on the spiral (Figma 19:1072)
const PLAID_WINDOW = {
	left: PJ1_LEFT_PX + 8,
	top: 8,
	width: 878,
	height: 184,
	radius: 8,
	scale: 2,
} as const;

// Figma 44:4550 Group 51 dimensions (1036 x 586) scaled to RIBBON_HEIGHT_PX (200 / 223 ≈ 0.8969)
const PORTAL_DESIGN = {
	width: 1036,
	height: 586,
	scale: 2,
} as const;

const MASK_SPEC = {
	// Expanded half-size of the flat screen-parallel portal in ribbon-px
	halfWidthRibbonPx: 448,
	halfHeightRibbonPx: 254,
	// Dither cell size in ribbon-px (crisp screen-aligned mosaic squares)
	pixelRibbonPx: 4.5,
	// Depth behind PJ1's front center for the flat cream backdrop (behind entire front coil wireframe, ahead of back coil)
	backdropDepthOffset: 3.2,
	// Depth ahead of PJ1's front center for the flat foreground (stripes, wordmark, mascots)
	foregroundDepthOffset: -0.45,
} as const;

// hackclub/horizons BG.svelte: 1 full tile period every 40s (120s in reduced motion)
const BG_TILE_PERIOD_SEC = 40;

// hackclub/horizons Stripes.svelte timing (ms)
const STRIPE_INTRO_DELAYS = [200, 300, 400] as const;
const STRIPE_INTRO_DURATION = 500;
const STRIPE_OUTRO_DELAYS = [0, 50, 100] as const;
const STRIPE_OUTRO_DURATION = 300;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Curved 878x184 rounded-rect Horizons banner on the spiral (Figma 19:1072)
const BANNER_WINDOW_FRAG_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uWindowSize;
uniform float uWindowRadius;
varying vec2 vUv;

void main() {
	vec2 px = vec2(vUv.x * uWindowSize.x, (1.0 - vUv.y) * uWindowSize.y);
	vec2 halfSize = uWindowSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uWindowRadius);
	float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uWindowRadius;
	float aa = max(fwidth(dist), 0.5);
	float alpha = 1.0 - smoothstep(-aa, aa, dist);
	if (alpha < 0.01) discard;

	vec3 rgb = texture2D(uMap, vUv).rgb;
	gl_FragColor = vec4(rgb, alpha);
}
`;

// Flat screen-parallel Horizons backdrop with BG.svelte diagonal checkerboard drift
const PORTAL_BG_FRAG_SHADER = /* glsl */ `
uniform sampler2D uCheckerMap;
uniform float uBgScroll;
uniform vec2 uBgParallax;
${HORIZONS_MOSAIC_MASK_GLSL}

void main() {
	float mask = horizonsMosaicMask(gl_FragCoord.xy);
	if (mask < 0.5) discard;
	vec2 rel = (gl_FragCoord.xy - uMaskCenter - uBgParallax * (uMaskHalfSize * 2.0)) / max(uMaskHalfSize.y * 2.0, 1.0);
	float ca = 0.823237;  // cos(-34.59 deg)
	float sa = -0.567698; // sin(-34.59 deg)
	vec2 rotUv = vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
	vec2 bgUv = rotUv * 1.25 + vec2(uBgScroll, uBgScroll);
	vec3 bg = texture2D(uCheckerMap, bgUv).rgb;
	gl_FragColor = vec4(bg, 1.0);
}
`;

// Flat screen-parallel Horizons foreground: analytical animated 3-stripe ribbon (Stripes.svelte)
// underneath the wordmark and breakout mascots, clipped by the same organic mosaic mask
const PORTAL_FG_FRAG_SHADER = /* glsl */ `
uniform sampler2D uForegroundMap;
uniform vec2 uStripeRange0;
uniform vec2 uStripeRange1;
uniform vec2 uStripeRange2;
uniform float uFgOpacity;
${HORIZONS_MOSAIC_MASK_GLSL}

float stripeBandAlpha(vec2 localPt, float yMin, float yMax, vec2 xRange, float sw) {
	float aay = max(fwidth(localPt.y), 0.75);
	float inY = smoothstep(yMin - aay, yMin + aay, localPt.y) *
		(1.0 - smoothstep(yMax - aay, yMax + aay, localPt.y));
	if (inY <= 0.001) return 0.0;

	float t = (localPt.x + sw * 0.5) / sw;
	float aax = max(fwidth(t), 0.0015);
	float inX = smoothstep(xRange.x - aax, xRange.x + aax, t) *
		(1.0 - smoothstep(xRange.y - aax, xRange.y + aax, t));
	return inY * inX;
}

void main() {
	float mask = horizonsMosaicMask(gl_FragCoord.xy);
	if (mask < 0.5) discard;

	vec2 portalUv = (gl_FragCoord.xy - uMaskCenter) / (uMaskHalfSize * 2.0) + 0.5;
	if (portalUv.y < 0.0 || portalUv.y > 1.0) discard;

	// Analytical diagonal 3-stripe ribbon (#FFA936, #F86D95, #46467C at -11.61 deg)
	vec2 px = vec2(portalUv.x * 1036.0, (1.0 - portalUv.y) * 586.0);
	vec2 d = px - vec2(518.0, 254.0);
	float ca = 0.979540;  // cos(-11.61 deg)
	float sa = -0.201247; // sin(-11.61 deg)
	vec2 localPt = vec2(d.x * ca + d.y * sa, -d.x * sa + d.y * ca);
	float sw = 1120.0;

	float a0 = stripeBandAlpha(localPt, -43.6, -19.4, uStripeRange0, sw);
	float a1 = stripeBandAlpha(localPt, -12.1,  12.1, uStripeRange1, sw);
	float a2 = stripeBandAlpha(localPt,  19.4,  43.6, uStripeRange2, sw);

	vec3 stripeCol = vec3(1.0, 0.6627, 0.2118) * a0 +
		vec3(0.9725, 0.4275, 0.5843) * a1 +
		vec3(0.2745, 0.2745, 0.4863) * a2;
	float stripeAlpha = clamp(a0 + a1 + a2, 0.0, 1.0);
	if (stripeAlpha > 0.001) {
		stripeCol /= stripeAlpha;
	}
	stripeAlpha *= smoothstep(0.14, 0.42, uMaskReveal);

	// Wordmark + mascots on top of the animated stripes (fades in as the plaid morphs into the portal)
	vec4 fg = texture2D(uForegroundMap, clamp(portalUv, 0.0, 1.0));
	fg.a *= uFgOpacity;
	float outAlpha = fg.a + stripeAlpha * (1.0 - fg.a);
	if (outAlpha < 0.01) discard;
	vec3 outRgb = (fg.rgb * fg.a + stripeCol * stripeAlpha * (1.0 - fg.a)) / outAlpha;
	gl_FragColor = vec4(outRgb, outAlpha);
}
`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

function makeCanvasTexture(
	canvas: HTMLCanvasElement,
	maxAnisotropy: number,
	repeat = false,
): THREE.CanvasTexture {
	const texture = new THREE.CanvasTexture(canvas);
	texture.anisotropy = maxAnisotropy;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
	texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
	return texture;
}

// Curved strip on the outward spiral face (used for the 878x184 plaid window & hit-testing)
function buildWindowStripGeometry(
	sampler: OutwardSurfaceSampler,
	leftPx: number,
	topPx: number,
	widthPx: number,
	heightPx: number,
	radialThickness: number,
	faceHeight: number,
	surfaceOffsetDelta: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = leftPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(leftPx + widthPx) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (widthPx * worldPerPx);
	const subdivisions = 72;
	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const surfaceOffset = radialThickness * 0.5 + surfaceOffsetDelta;
		const halfB = faceHeight * 0.5;
		const yTop = halfB - (topPx / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot = halfB - ((topPx + heightPx) / RIBBON_HEIGHT_PX) * faceHeight;
		const topPts: THREE.Vector3[] = [];
		const botPts: THREE.Vector3[] = [];
		const uVals: number[] = [];
		const forwardIsRight = sampler.sampleAtOutwardArc(sStart).forwardIsRight;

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

// Draws a seamlessly tileable 1024x1024 cream + checkerboard + mini-checker cluster tile
// (rotated and scrolled in the GPU fragment shader to match hackclub/horizons BG.svelte)
function paintSeamlessCheckerTile(canvas: HTMLCanvasElement) {
	const ctx = canvas.getContext('2d');
	if (!ctx) return;

	const s = canvas.width;
	const half = s * 0.5;
	ctx.save();
	ctx.fillStyle = '#f3e8d8';
	ctx.fillRect(0, 0, s, s);

	// 1. Large 2x2 seamless checkerboard (512x512 cells)
	ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
	ctx.fillRect(0, 0, half, half);
	ctx.fillRect(half, half, half, half);

	// 2. Mini-checker clusters placed inside the cream quadrants so they wrap seamlessly
	const drawCluster = (
		cx: number,
		cy: number,
		cell: number,
		cols: number,
		rows: number,
		alpha = 0.46,
	) => {
		ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
		const ox = cx - (cols * cell) * 0.5;
		const oy = cy - (rows * cell) * 0.5;
		for (let c = 0; c < cols; c++) {
			for (let r = 0; r < rows; r++) {
				if (((c + r) & 1) === 0) {
					ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
				}
			}
		}
	};

	drawCluster(half * 1.5, half * 0.5, 42, 4, 4, 0.46);
	drawCluster(half * 0.5, half * 1.5, 34, 5, 5, 0.48);
	drawCluster(half * 0.82, half * 0.82, 28, 3, 3, 0.32);

	ctx.restore();
}

export class Pj1HorizonsOverlay {
	readonly group = new THREE.Group();
	readonly maskUniforms: HorizonsMaskUniforms;

	private readonly plaidWindowMesh: THREE.Mesh;
	private readonly portalBgMesh: THREE.Mesh;
	private readonly portalFgMesh: THREE.Mesh;

	private readonly windowCanvas: HTMLCanvasElement;
	private readonly windowTexture: THREE.CanvasTexture;
	private readonly checkerCanvas: HTMLCanvasElement;
	private readonly checkerTexture: THREE.CanvasTexture;
	private readonly fgCanvas: HTMLCanvasElement;
	private readonly fgTexture: THREE.CanvasTexture;

	private readonly plaidWindowMaterial: THREE.ShaderMaterial;
	private readonly portalBgMaterial: THREE.ShaderMaterial;
	private readonly portalFgMaterial: THREE.ShaderMaterial;

	private readonly bgScrollUniform = { value: 0 };

	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly midCenterLocal: THREE.Vector3;
	private readonly midNormalLocal: THREE.Vector3;
	private readonly topMidLocal: THREE.Vector3;
	private readonly botMidLocal: THREE.Vector3;
	private readonly windowSampleCols: {
		top: THREE.Vector3;
		bot: THREE.Vector3;
		normal: THREE.Vector3;
	}[] = [];

	private readonly tmpWorldCenter = new THREE.Vector3();
	private readonly tmpWorldNormal = new THREE.Vector3();
	private readonly tmpWorldTop = new THREE.Vector3();
	private readonly tmpWorldBot = new THREE.Vector3();
	private readonly tmpToCam = new THREE.Vector3();
	private readonly tmpCamForward = new THREE.Vector3();
	private readonly tmpBufSize = new THREE.Vector2();
	private readonly anchorVec = new THREE.Vector3();

	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private logoImg: HTMLImageElement | null = null;
	private mascotsImg: HTMLImageElement | null = null;
	private lastNow = -Infinity;
	private bgScroll = 0;
	private lastFacing = -1;
	private stripesState: 'hidden' | 'intro' | 'outro' = 'hidden';
	private stripesStateStart = -Infinity;
	private disposed = false;

	constructor(
		renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
		sharedMaskUniforms?: HorizonsMaskUniforms,
	) {
		this.onUpdate = onUpdate;
		this.maskUniforms = sharedMaskUniforms ?? createHorizonsMaskUniforms();
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);

		// 1. Curved 878x184 Horizons banner canvas (Figma 19:1072)
		this.windowCanvas = document.createElement('canvas');
		this.windowCanvas.width = Math.round(PLAID_WINDOW.width * PLAID_WINDOW.scale);
		this.windowCanvas.height = Math.round(
			PLAID_WINDOW.height * PLAID_WINDOW.scale,
		);
		this.windowTexture = makeCanvasTexture(
			this.windowCanvas,
			maxAnisotropy,
			false,
		);

		// 2. Seamless repeating cream checkerboard tile for the expanded flat portal (BG.svelte)
		this.checkerCanvas = document.createElement('canvas');
		this.checkerCanvas.width = 1024;
		this.checkerCanvas.height = 1024;
		paintSeamlessCheckerTile(this.checkerCanvas);
		this.checkerTexture = makeCanvasTexture(
			this.checkerCanvas,
			maxAnisotropy,
			true,
		);

		// 3. Flat screen-parallel Horizons foreground canvas (wordmark + mascots; stripes are GPU-animated)
		this.fgCanvas = document.createElement('canvas');
		this.fgCanvas.width = PORTAL_DESIGN.width * PORTAL_DESIGN.scale;
		this.fgCanvas.height = PORTAL_DESIGN.height * PORTAL_DESIGN.scale;
		this.fgTexture = makeCanvasTexture(this.fgCanvas, maxAnisotropy, false);

		// Curved 878x184 rounded-rect Horizons banner on the spiral (Figma 19:1072)
		this.plaidWindowMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: BANNER_WINDOW_FRAG_SHADER,
			transparent: true,
			depthTest: true,
			depthWrite: false,
			uniforms: {
				uMap: { value: this.windowTexture },
				uWindowSize: {
					value: new THREE.Vector2(PLAID_WINDOW.width, PLAID_WINDOW.height),
				},
				uWindowRadius: { value: PLAID_WINDOW.radius },
			},
		});

		this.plaidWindowMesh = new THREE.Mesh(
			buildWindowStripGeometry(
				initialSampler,
				PLAID_WINDOW.left,
				PLAID_WINDOW.top,
				PLAID_WINDOW.width,
				PLAID_WINDOW.height,
				radialThickness,
				faceHeight,
				0.0024,
			),
			this.plaidWindowMaterial,
		);
		this.plaidWindowMesh.renderOrder = 0.5;

		// Backdrop plane: AlwaysDepth layers cleanly over spiral fills while still
		// enabling GL_DEPTH_TEST so depthWrite actually writes zMid+3.2 (hiding the backside spiral)
		this.portalBgMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: PORTAL_BG_FRAG_SHADER,
			transparent: true,
			depthTest: true,
			depthFunc: THREE.AlwaysDepth,
			depthWrite: true,
			uniforms: {
				uCheckerMap: { value: this.checkerTexture },
				uBgScroll: this.bgScrollUniform,
				uBgParallax: { value: new THREE.Vector2() },
				...this.maskUniforms,
			},
		});

		// Foreground plane: renders animated diagonal stripes + wordmark + mascots cleanly over the wireframe
		const initRange = this.reducedMotion
			? new THREE.Vector2(0, 1)
			: new THREE.Vector2(0, 0);
		this.portalFgMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: PORTAL_FG_FRAG_SHADER,
			transparent: true,
			depthTest: false,
			depthWrite: false,
			uniforms: {
				uForegroundMap: { value: this.fgTexture },
				uStripeRange0: { value: initRange.clone() },
				uStripeRange1: { value: initRange.clone() },
				uStripeRange2: { value: initRange.clone() },
				uFgOpacity: { value: this.reducedMotion ? 1 : 0 },
				...this.maskUniforms,
			},
		});

		this.portalBgMesh = new THREE.Mesh(
			new THREE.PlaneGeometry(1, 1),
			this.portalBgMaterial,
		);
		this.portalBgMesh.renderOrder = 0.52;
		this.portalBgMesh.frustumCulled = false;

		this.portalFgMesh = new THREE.Mesh(
			new THREE.PlaneGeometry(1, 1),
			this.portalFgMaterial,
		);
		this.portalFgMesh.renderOrder = 1.2;
		this.portalFgMesh.frustumCulled = false;

		// Reference anchors at the midpoint of PJ1
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const pj1Start = PJ1_LEFT_PX * worldPerPx;
		const pj1End = Math.min(
			initialSampler.totalOutwardLength,
			pj1Start + PJ1_WIDTH_PX * worldPerPx,
		);
		const mid = initialSampler.sampleAtOutwardArc((pj1Start + pj1End) * 0.5);
		const surfaceOffset = radialThickness * 0.5 + 0.0024;
		const halfB = faceHeight * 0.5;

		this.midCenterLocal = mid.center
			.clone()
			.addScaledVector(mid.U, surfaceOffset);
		this.midNormalLocal = mid.U.clone().normalize();
		this.topMidLocal = this.midCenterLocal
			.clone()
			.addScaledVector(mid.upDir, halfB);
		this.botMidLocal = this.midCenterLocal
			.clone()
			.addScaledVector(mid.upDir, -halfB);
		// Sample points along the curved 878x184 plaid window to compute its exact foreshortened
		// screen bounding box so the mosaic mask morphs directly out of/into the actual curved shape
		const winStart = PLAID_WINDOW.left * worldPerPx;
		const winEnd = Math.min(
			initialSampler.totalOutwardLength,
			(PLAID_WINDOW.left + PLAID_WINDOW.width) * worldPerPx,
		);
		const winYTop = halfB - (PLAID_WINDOW.top / RIBBON_HEIGHT_PX) * faceHeight;
		const winYBot =
			halfB -
			((PLAID_WINDOW.top + PLAID_WINDOW.height) / RIBBON_HEIGHT_PX) * faceHeight;
		const sampleCount = 9;
		for (let i = 0; i < sampleCount; i++) {
			const s = winStart + ((winEnd - winStart) * i) / (sampleCount - 1);
			const sample = initialSampler.sampleAtOutwardArc(s);
			const base = sample.center
				.clone()
				.addScaledVector(sample.U, surfaceOffset);
			this.windowSampleCols.push({
				top: base.clone().addScaledVector(sample.upDir, winYTop),
				bot: base.clone().addScaledVector(sample.upDir, winYBot),
				normal: sample.U.clone().normalize(),
			});
		}

		this.group.add(this.plaidWindowMesh, this.portalBgMesh, this.portalFgMesh);

		this.paintWindowBanner();
		this.paintForeground();
		void this.loadAssets();
	}

	get facing(): number {
		return this.lastFacing;
	}

	private async loadAssets() {
		const [logo, mascots] = await Promise.all([
			loadImage('/images/horizons-logo.svg'),
			loadImage('/images/horizons-mascots.png'),
		]);

		if (this.disposed) return;
		this.logoImg = logo;
		this.mascotsImg = mascots;
		this.paintWindowBanner();
		this.paintForeground();
		this.onUpdate?.();
	}

	// Paints the curved 878x184 Horizons banner (Figma 19:1072)
	private paintWindowBanner() {
		const ctx = this.windowCanvas.getContext('2d');
		if (!ctx) return;
		const w = PLAID_WINDOW.width;
		const h = PLAID_WINDOW.height;

		ctx.save();
		ctx.scale(PLAID_WINDOW.scale, PLAID_WINDOW.scale);

		// 1. Warm cream background + tilted checkerboards (Figma 19:1668)
		ctx.fillStyle = '#f3e8d8';
		ctx.fillRect(0, 0, w, h);

		ctx.save();
		ctx.translate(w * 0.5, h * 0.5);
		ctx.rotate((-34.59 * Math.PI) / 180);
		ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
		const bigCell = 234.55;
		for (let gx = -4; gx <= 4; gx++) {
			for (let gy = -3; gy <= 3; gy++) {
				if (((gx + gy) & 1) === 0) {
					ctx.fillRect(
						gx * bigCell - 85,
						gy * bigCell - 65,
						bigCell,
						bigCell,
					);
				}
			}
		}
		ctx.restore();

		const drawCluster = (
			cx: number,
			cy: number,
			cell: number,
			cols: number,
			rows: number,
		) => {
			ctx.save();
			ctx.translate(cx, cy);
			ctx.rotate((-34.59 * Math.PI) / 180);
			ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
			const ox = -(cols * cell) * 0.5;
			const oy = -(rows * cell) * 0.5;
			for (let c = 0; c < cols; c++) {
				for (let r = 0; r < rows; r++) {
					if (((c + r) & 1) === 0) {
						ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
					}
				}
			}
			ctx.restore();
		};
		drawCluster(430, 152, 16, 4, 4);
		drawCluster(568, 162, 19, 3, 3);
		drawCluster(735, 134, 15, 4, 4);
		drawCluster(215, 18, 22, 2, 2);

		// 2. Diagonal 3-stripe ribbon (Figma 19:1663)
		ctx.save();
		ctx.translate(421.56, 55.82);
		ctx.rotate((-11.61 * Math.PI) / 180);
		const sw = 970.25;
		const sh = 78.12;
		const ox = -sw * 0.5;
		const oy = -sh * 0.5;
		ctx.fillStyle = '#ffa936';
		ctx.fillRect(ox, oy, sw, 21.69);
		ctx.fillStyle = '#f86d95';
		ctx.fillRect(ox, oy + 28.21, sw, 21.69);
		ctx.fillStyle = '#46467c';
		ctx.fillRect(ox, oy + 56.43, sw, 21.69);
		ctx.restore();

		// 3. "HACK CLUB HORIZONS" wordmark (Figma 19:1664)
		if (this.logoImg) {
			ctx.drawImage(this.logoImg, 30.05, 43.24, 445.91, 98.09);
		}

		// 4. Mascots pinned to right edge (Figma 19:1661)
		if (this.mascotsImg) {
			ctx.drawImage(this.mascotsImg, 775, 0, 109.19, 183.69);
		}

		ctx.restore();
		this.windowTexture.needsUpdate = true;
	}

	// Paints flat Horizons wordmark + mascots in Figma 44:4550 Group 51 coordinates (1036 x 586)
	private paintForeground() {
		const ctx = this.fgCanvas.getContext('2d');
		if (!ctx) return;

		ctx.clearRect(0, 0, this.fgCanvas.width, this.fgCanvas.height);
		ctx.save();
		ctx.scale(PORTAL_DESIGN.scale, PORTAL_DESIGN.scale);

		// 1. "HACK CLUB HORIZONS" wordmark (Figma 44:5134 relative to Group 51)
		if (this.logoImg) {
			ctx.drawImage(this.logoImg, 112.84, 235.09, 535.37, 114.07);
		}

		// 2. Mascots peeking from & bleeding right off the dithered right edge of the mask
		if (this.mascotsImg) {
			ctx.drawImage(this.mascotsImg, 892, 50, 156.26, 262.87);
		}

		ctx.restore();
		this.fgTexture.needsUpdate = true;
	}

	private positionScreenPlane(
		mesh: THREE.Mesh,
		camera: THREE.PerspectiveCamera,
		zMid: number,
		depthOffset: number,
		halfW: number,
		halfH: number,
		marginPx: number,
		bufW: number,
		bufH: number,
	) {
		const planeDepth = Math.max(camera.near + 0.1, zMid + depthOffset);
		const depthRatio = planeDepth / zMid;
		mesh.position
			.copy(camera.position)
			.addScaledVector(this.tmpToCam, depthRatio);
		mesh.quaternion.copy(camera.quaternion);

		const viewH =
			2 * planeDepth * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
		const viewW = viewH * camera.aspect;
		const planeW = ((halfW * 2 + marginPx) / bufW) * viewW;
		const planeH = ((halfH * 2 + marginPx) / bufH) * viewH;
		mesh.scale.set(planeW, planeH, 1);
	}

	// Syncs the morphing mosaic mask and flat portal planes
	syncCamera(
		camera: THREE.PerspectiveCamera,
		renderer: THREE.WebGLRenderer,
		transitionReveal = 0,
		/** Only the project the scroll is on may open from facing alone, so windows on other turns or orbited into view stay shut. */
		focused = true,
	) {
		renderer.getDrawingBufferSize(this.tmpBufSize);
		const bufW = Math.max(1, this.tmpBufSize.x);
		const bufH = Math.max(1, this.tmpBufSize.y);

		this.tmpWorldCenter.copy(this.midCenterLocal);
		this.plaidWindowMesh.localToWorld(this.tmpWorldCenter);

		// Outside the project handoff, camera facing drives the morph from the curved window to the mosaic portal.
		this.tmpWorldNormal
			.copy(this.midNormalLocal)
			.transformDirection(this.plaidWindowMesh.matrixWorld)
			.normalize();
		this.tmpToCam.subVectors(camera.position, this.tmpWorldCenter).normalize();
		const facing = this.tmpWorldNormal.dot(this.tmpToCam);
		this.lastFacing = facing;

		// Scroll-driven handoffs must not fire when the camera is orbited away from (or behind) the window.
		const scrollReveal = transitionReveal * THREE.MathUtils.smoothstep(facing, 0.75, 0.9);
		const reveal = Math.max(scrollReveal, focused ? THREE.MathUtils.smoothstep(facing, 0.915, 0.972) : 0);
		this.maskUniforms.uMaskReveal.value = reveal;

		const portalVisible = reveal > 0.001;
		this.portalBgMesh.visible = portalVisible;
		this.portalFgMesh.visible = portalVisible;
		if (!portalVisible) return;

		computePortalBgParallax(
			camera,
			this.tmpWorldNormal,
			this.portalBgMaterial.uniforms.uBgParallax.value,
			this.reducedMotion,
		);

		// Project PJ1 center, top, and bottom into drawing-buffer pixel coordinates (gl_FragCoord.xy)
		this.tmpWorldTop.copy(this.topMidLocal);
		this.plaidWindowMesh.localToWorld(this.tmpWorldTop);
		this.tmpWorldBot.copy(this.botMidLocal);
		this.plaidWindowMesh.localToWorld(this.tmpWorldBot);

		const projCenter = this.anchorVec.copy(this.tmpWorldCenter).project(camera);
		const projTop = this.tmpWorldTop.project(camera);
		const projBot = this.tmpWorldBot.project(camera);

		const centerX = (projCenter.x * 0.5 + 0.5) * bufW;
		const centerY = (projCenter.y * 0.5 + 0.5) * bufH;
		this.maskUniforms.uMaskCenter.value.set(centerX, centerY);

		const ribbonHeightBufPx = Math.max(
			1,
			Math.hypot(
				(projTop.x - projBot.x) * 0.5 * bufW,
				(projTop.y - projBot.y) * 0.5 * bufH,
			),
		);
		const pxScale = ribbonHeightBufPx / RIBBON_HEIGHT_PX;
		const halfW = MASK_SPEC.halfWidthRibbonPx * pxScale;
		const halfH = MASK_SPEC.halfHeightRibbonPx * pxScale;
		const cellPx = Math.max(2, Math.round(MASK_SPEC.pixelRibbonPx * pxScale));

		// Compute the actual projected screen-space bounding box of the front-facing curved plaid window
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const col of this.windowSampleCols) {
			this.tmpWorldTop.copy(col.top);
			this.plaidWindowMesh.localToWorld(this.tmpWorldTop);
			this.tmpWorldNormal
				.copy(col.normal)
				.transformDirection(this.plaidWindowMesh.matrixWorld)
				.normalize();
			this.tmpToCam.subVectors(camera.position, this.tmpWorldTop).normalize();
			if (this.tmpWorldNormal.dot(this.tmpToCam) <= 0.04) continue;

			const ptTop = this.tmpWorldTop.project(camera);
			const tx = (ptTop.x * 0.5 + 0.5) * bufW;
			const ty = (ptTop.y * 0.5 + 0.5) * bufH;
			if (tx < minX) minX = tx;
			if (tx > maxX) maxX = tx;
			if (ty < minY) minY = ty;
			if (ty > maxY) maxY = ty;

			this.tmpWorldBot.copy(col.bot);
			this.plaidWindowMesh.localToWorld(this.tmpWorldBot);
			const ptBot = this.tmpWorldBot.project(camera);
			const bx = (ptBot.x * 0.5 + 0.5) * bufW;
			const by = (ptBot.y * 0.5 + 0.5) * bufH;
			if (bx < minX) minX = bx;
			if (bx > maxX) maxX = bx;
			if (by < minY) minY = by;
			if (by > maxY) maxY = by;
		}

		if (minX < maxX && minY < maxY) {
			const inset = cellPx * 1.5;
			this.maskUniforms.uMaskStartCenter.value.set(
				(minX + maxX) * 0.5,
				(minY + maxY) * 0.5,
			);
			this.maskUniforms.uMaskStartHalfSize.value.set(
				Math.max(2, (maxX - minX) * 0.5 - inset),
				Math.max(2, (maxY - minY) * 0.5 - inset),
			);
		} else {
			this.maskUniforms.uMaskStartCenter.value.set(centerX, centerY);
			this.maskUniforms.uMaskStartHalfSize.value.set(
				Math.max(2, halfW * 0.4),
				Math.max(2, 82 * pxScale),
			);
		}

		this.maskUniforms.uMaskHalfSize.value.set(halfW, halfH);
		this.maskUniforms.uMaskPixelSize.value = cellPx;

		camera.getWorldDirection(this.tmpCamForward);
		this.tmpToCam.subVectors(this.tmpWorldCenter, camera.position);
		const zMid = this.tmpToCam.dot(this.tmpCamForward);
		if (zMid <= 0.2) {
			this.maskUniforms.uMaskReveal.value = 0;
			this.portalBgMesh.visible = false;
			this.portalFgMesh.visible = false;
			return;
		}

		const marginPx = cellPx * 28;
		this.positionScreenPlane(
			this.portalBgMesh,
			camera,
			zMid,
			MASK_SPEC.backdropDepthOffset,
			halfW,
			halfH,
			marginPx,
			bufW,
			bufH,
		);
		this.positionScreenPlane(
			this.portalFgMesh,
			camera,
			zMid,
			MASK_SPEC.foregroundDepthOffset,
			halfW,
			halfH,
			marginPx,
			bufW,
			bufH,
		);
	}

	needsAnimation(): boolean {
		return !this.disposed && this.maskUniforms.uMaskReveal.value > 0.001;
	}

	get isPortalInView(): boolean {
		return this.portalFgMesh.visible && isPortalMaskInView(this.maskUniforms, this.tmpBufSize);
	}

	// Drives BG.svelte diagonal drift + Stripes.svelte staggered intro/outro when portal is active
	update(now: number): boolean {
		if (this.disposed) return false;
		const reveal = this.maskUniforms.uMaskReveal.value;
		if (reveal <= 0.001) {
			this.lastNow = -Infinity;
			if (this.stripesState !== 'hidden') {
				this.stripesState = 'hidden';
				if (!this.reducedMotion) {
					this.portalFgMaterial.uniforms.uStripeRange0.value.set(0, 0);
					this.portalFgMaterial.uniforms.uStripeRange1.value.set(0, 0);
					this.portalFgMaterial.uniforms.uStripeRange2.value.set(0, 0);
				}
			}
			this.portalFgMaterial.uniforms.uFgOpacity.value = 0;
			return false;
		}

		const dtSec =
			this.lastNow >= 0 ? Math.min(Math.max(0, (now - this.lastNow) / 1000), 0.05) : 1 / 60;
		this.lastNow = now;

		// 1. Seamless diagonal checkerboard drift (BG.svelte: 40s period, 3x slower under reduced motion)
		const period = this.reducedMotion
			? BG_TILE_PERIOD_SEC * 3
			: BG_TILE_PERIOD_SEC;
		this.bgScroll = (this.bgScroll + dtSec / period) % 1;
		this.bgScrollUniform.value = this.bgScroll;

		// 2. Foreground wordmark/mascots fade + Stripes.svelte staggered intro/outro

		if (this.reducedMotion) {
			this.portalFgMaterial.uniforms.uStripeRange0.value.set(0, 1);
			this.portalFgMaterial.uniforms.uStripeRange1.value.set(0, 1);
			this.portalFgMaterial.uniforms.uStripeRange2.value.set(0, 1);
			this.portalFgMaterial.uniforms.uFgOpacity.value = 1;
			return true;
		}

		this.portalFgMaterial.uniforms.uFgOpacity.value = THREE.MathUtils.smoothstep(
			reveal,
			0.22,
			0.68,
		);

		if (reveal >= 0.45 && this.stripesState !== 'intro') {
			this.stripesState = 'intro';
			this.stripesStateStart = now;
		} else if (reveal < 0.4 && this.stripesState === 'intro') {
			this.stripesState = 'outro';
			this.stripesStateStart = now;
		}

		const elapsed = Math.max(0, now - this.stripesStateStart);
		const ranges = [
			this.portalFgMaterial.uniforms.uStripeRange0.value as THREE.Vector2,
			this.portalFgMaterial.uniforms.uStripeRange1.value as THREE.Vector2,
			this.portalFgMaterial.uniforms.uStripeRange2.value as THREE.Vector2,
		];

		if (this.stripesState === 'intro') {
			for (let i = 0; i < 3; i++) {
				const raw = THREE.MathUtils.clamp(
					(elapsed - STRIPE_INTRO_DELAYS[i]) / STRIPE_INTRO_DURATION,
					0,
					1,
				);
				// ease-out cubic matching Stripes.svelte expandWidth
				const eased = 1 - Math.pow(1 - raw, 3);
				ranges[i].set(0, eased);
			}
		} else if (this.stripesState === 'outro') {
			for (let i = 0; i < 3; i++) {
				const raw = THREE.MathUtils.clamp(
					(elapsed - STRIPE_OUTRO_DELAYS[i]) / STRIPE_OUTRO_DURATION,
					0,
					1,
				);
				// ease-in cubic matching Stripes.svelte collapseWidth (margin-left: auto)
				const eased = Math.pow(raw, 3);
				ranges[i].set(eased, 1);
			}
		} else {
			for (let i = 0; i < 3; i++) {
				ranges[i].set(0, 0);
			}
		}

		return true;
	}

	hitTest(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const [hit] = this.raycaster.intersectObject(this.plaidWindowMesh, false);
		if (!hit) return false;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return !(occluder && occluder.distance < hit.distance - 1e-4);
	}

	handleClick(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		if (!this.hitTest(clientX, clientY, canvas, camera, occluders)) {
			return false;
		}
		window.open(PROJECT_URL, '_blank', 'noopener,noreferrer');
		return true;
	}

	dispose() {
		this.disposed = true;
		for (const mesh of [
			this.plaidWindowMesh,
			this.portalBgMesh,
			this.portalFgMesh,
		]) {
			mesh.geometry.dispose();
			this.group.remove(mesh);
		}
		this.plaidWindowMaterial.dispose();
		this.portalBgMaterial.dispose();
		this.portalFgMaterial.dispose();
		this.windowTexture.dispose();
		this.checkerTexture.dispose();
		this.fgTexture.dispose();
	}
}
