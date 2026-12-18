import * as THREE from 'three';
import {
	computePortalBgParallax,
	createHorizonsMaskUniforms,
	HORIZONS_MOSAIC_MASK_GLSL,
	isPortalMaskInView,
	PORTAL_BG_BLEED_PX,
	type HorizonsMaskUniforms,
} from './horizons-mask';
import { PJ1_LEFT_PX, PJ1_WIDTH_PX } from './pj1-horizons';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Immediately after PJ1 (Horizons) inside the raised PROJECTS section.
// - Figma 49:5897 ("PJ2 Plaided"): 878x184 rounded-rect Midnight castle window on the spiral
// - Figma 49:6092 ("PJ2", 950x562): morphs into a flat screen-parallel organic mosaic portal
//   with giant castle silhouette, MIDNIGHT logo, and monocle crow over the spiral wireframe
export const PJ2_LEFT_PX = PJ1_LEFT_PX + PJ1_WIDTH_PX;
export const PJ2_WIDTH_PX = 894;
const PROJECT_URL = 'https://midnight.hackclub.com';

const PLAID_WINDOW = {
	left: PJ2_LEFT_PX + 8,
	top: 8,
	width: 878,
	height: 184,
	radius: 8,
	scale: 2,
} as const;

const PORTAL_DESIGN = {
	width: 950,
	height: 562,
	scale: 2,
} as const;

const MASK_SPEC = {
	halfWidthRibbonPx: 448,
	halfHeightRibbonPx: 254,
	pixelRibbonPx: 4.5,
	backdropDepthOffset: 3.2,
	foregroundDepthOffset: -0.45,
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Curved 878x184 rounded-rect Midnight banner window on the spiral (Figma 49:5897)
const WINDOW_FRAG_SHADER = /* glsl */ `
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

// Flat screen-parallel Midnight backdrop (#f24b4b sky + #453b61 castle silhouette) clipped by mosaic mask
const PORTAL_BG_FRAG_SHADER = /* glsl */ `
uniform sampler2D uBgMap;
uniform vec2 uBgParallax;
uniform vec2 uBgUvScale;
${HORIZONS_MOSAIC_MASK_GLSL}

void main() {
	float mask = horizonsMosaicMask(gl_FragCoord.xy);
	if (mask < 0.5) discard;
	vec2 portalUv = (gl_FragCoord.xy - uMaskCenter) / (uMaskHalfSize * 2.0) + 0.5 - uBgParallax;
	vec2 bgUv = (portalUv - 0.5) * uBgUvScale + 0.5;
	vec3 bg = texture2D(uBgMap, clamp(bgUv, 0.0, 1.0)).rgb;
	gl_FragColor = vec4(bg, 1.0);
}
`;

// Flat screen-parallel Midnight foreground (MIDNIGHT logo + monocle crow) clipped by mosaic mask
const PORTAL_FG_FRAG_SHADER = /* glsl */ `
uniform sampler2D uFgMap;
uniform float uFgOpacity;
${HORIZONS_MOSAIC_MASK_GLSL}

void main() {
	float mask = horizonsMosaicMask(gl_FragCoord.xy);
	if (mask < 0.5) discard;
	vec2 portalUv = (gl_FragCoord.xy - uMaskCenter) / (uMaskHalfSize * 2.0) + 0.5;
	if (portalUv.y < 0.0 || portalUv.y > 1.0) discard;
	vec4 fg = texture2D(uFgMap, clamp(portalUv, 0.0, 1.0));
	fg.a *= uFgOpacity;
	if (fg.a < 0.01) discard;
	gl_FragColor = fg;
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
): THREE.CanvasTexture {
	const texture = new THREE.CanvasTexture(canvas);
	texture.anisotropy = maxAnisotropy;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.magFilter = THREE.LinearFilter;
	texture.wrapS = THREE.ClampToEdgeWrapping;
	texture.wrapT = THREE.ClampToEdgeWrapping;
	return texture;
}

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

export class Pj2MidnightOverlay {
	readonly group = new THREE.Group();
	readonly maskUniforms: HorizonsMaskUniforms;

	private readonly windowMesh: THREE.Mesh;
	private readonly portalBgMesh: THREE.Mesh;
	private readonly portalFgMesh: THREE.Mesh;

	private readonly windowCanvas: HTMLCanvasElement;
	private readonly windowTexture: THREE.CanvasTexture;
	private readonly bgCanvas: HTMLCanvasElement;
	private readonly bgTexture: THREE.CanvasTexture;
	private readonly fgCanvas: HTMLCanvasElement;
	private readonly fgTexture: THREE.CanvasTexture;

	private readonly windowMaterial: THREE.ShaderMaterial;
	private readonly portalBgMaterial: THREE.ShaderMaterial;
	private readonly portalFgMaterial: THREE.ShaderMaterial;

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
	private castleImg: HTMLImageElement | null = null;
	private towerImg: HTMLImageElement | null = null;
	private logoObliqueImg: HTMLImageElement | null = null;
	private logoFrontImg: HTMLImageElement | null = null;
	private crowsImg: HTMLImageElement | null = null;
	private lastFacing = -1;
	private disposed = false;

	constructor(
		renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.maskUniforms = createHorizonsMaskUniforms();
		// Deep midnight navy-black for PROJECTS LEDs against the #f24b4b coral-red sky
		this.maskUniforms.uMaskHeaderColor.value.set(0x1a1529);

		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);

		this.windowCanvas = document.createElement('canvas');
		this.windowCanvas.width = PLAID_WINDOW.width * PLAID_WINDOW.scale;
		this.windowCanvas.height = PLAID_WINDOW.height * PLAID_WINDOW.scale;
		this.windowTexture = makeCanvasTexture(this.windowCanvas, maxAnisotropy);

		const bgDesignW = PORTAL_DESIGN.width + PORTAL_BG_BLEED_PX * 2;
		const bgDesignH = PORTAL_DESIGN.height + PORTAL_BG_BLEED_PX * 2;
		this.bgCanvas = document.createElement('canvas');
		this.bgCanvas.width = bgDesignW * PORTAL_DESIGN.scale;
		this.bgCanvas.height = bgDesignH * PORTAL_DESIGN.scale;
		this.bgTexture = makeCanvasTexture(this.bgCanvas, maxAnisotropy);

		this.fgCanvas = document.createElement('canvas');
		this.fgCanvas.width = PORTAL_DESIGN.width * PORTAL_DESIGN.scale;
		this.fgCanvas.height = PORTAL_DESIGN.height * PORTAL_DESIGN.scale;
		this.fgTexture = makeCanvasTexture(this.fgCanvas, maxAnisotropy);

		this.windowMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: WINDOW_FRAG_SHADER,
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

		this.windowMesh = new THREE.Mesh(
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
			this.windowMaterial,
		);
		this.windowMesh.renderOrder = 0.5;

		this.portalBgMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: PORTAL_BG_FRAG_SHADER,
			transparent: true,
			depthTest: true,
			depthFunc: THREE.AlwaysDepth,
			depthWrite: true,
			uniforms: {
				uBgMap: { value: this.bgTexture },
				uBgParallax: { value: new THREE.Vector2() },
				uBgUvScale: {
					value: new THREE.Vector2(
						PORTAL_DESIGN.width / bgDesignW,
						PORTAL_DESIGN.height / bgDesignH,
					),
				},
				...this.maskUniforms,
			},
		});

		this.portalFgMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: PORTAL_FG_FRAG_SHADER,
			transparent: true,
			depthTest: false,
			depthWrite: false,
			uniforms: {
				uFgMap: { value: this.fgTexture },
				uFgOpacity: { value: 0 },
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

		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const pj2Start = PJ2_LEFT_PX * worldPerPx;
		const pj2End = Math.min(
			initialSampler.totalOutwardLength,
			pj2Start + PJ2_WIDTH_PX * worldPerPx,
		);
		const mid = initialSampler.sampleAtOutwardArc((pj2Start + pj2End) * 0.5);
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

		this.group.add(this.windowMesh, this.portalBgMesh, this.portalFgMesh);

		this.paintAll();
		void this.loadAssets();
	}

	get facing(): number {
		return this.lastFacing;
	}

	private async loadAssets() {
		const [castle, tower, oblique, front, crows] = await Promise.all([
			loadImage('/images/midnight/castle.png'),
			loadImage('/images/midnight/castle-tower.svg'),
			loadImage('/images/midnight/logo-oblique.svg'),
			loadImage('/images/midnight/logo-front.svg'),
			loadImage('/images/midnight/crows.png'),
		]);
		if (this.disposed) return;
		this.castleImg = castle;
		this.towerImg = tower;
		this.logoObliqueImg = oblique;
		this.logoFrontImg = front;
		this.crowsImg = crows;
		this.paintAll();
		this.onUpdate?.();
	}

	private paintAll() {
		this.paintWindow();
		this.paintPortalBg();
		this.paintPortalFg();
	}

	// Curved 878x184 Midnight window (Figma 49:5897)
	private paintWindow() {
		const ctx = this.windowCanvas.getContext('2d');
		if (!ctx) return;
		const w = PLAID_WINDOW.width;
		const h = PLAID_WINDOW.height;

		ctx.save();
		ctx.scale(PLAID_WINDOW.scale, PLAID_WINDOW.scale);

		// Coral red sky
		ctx.fillStyle = '#f24b4b';
		ctx.fillRect(0, 0, w, h);

		// Tilted twilight-purple ground strip (49:5900)
		ctx.save();
		ctx.translate(w * 0.5 - 134.23, h * 0.5 + 144.67);
		ctx.rotate((0.89 * Math.PI) / 180);
		ctx.fillStyle = '#453b61';
		ctx.fillRect(-1377.773 * 0.5, -140.177 * 0.5, 1377.773, 140.177);
		ctx.restore();

		// Castle silhouette on the right (49:5901)
		if (this.castleImg) {
			ctx.save();
			ctx.translate(w * 0.5 + 264.06, h * 0.5 + 4.79);
			ctx.rotate((0.97 * Math.PI) / 180);
			ctx.drawImage(
				this.castleImg,
				-266.653 * 0.5,
				-175.602 * 0.5,
				266.653,
				175.602,
			);
			ctx.restore();
		}

		// Rightmost spire tower (41:4149)
		if (this.towerImg) {
			ctx.drawImage(
				this.towerImg,
				w * 0.5 + 374.8 - 66.769 * 0.5,
				h * 0.5 + 4.79 - 235.258 * 0.5,
				66.769,
				235.258,
			);
		}

		// MIDNIGHT oblique extrusion (41:3952)
		if (this.logoObliqueImg) {
			ctx.drawImage(
				this.logoObliqueImg,
				w * 0.5 - 191.04 - 271.736 * 0.5,
				h * 0.5 - 4.6 - 95.441 * 0.5,
				271.736,
				95.441,
			);
		}

		// MIDNIGHT front face (41:4116, rotated -4.25 deg)
		if (this.logoFrontImg) {
			ctx.save();
			ctx.translate(w * 0.5 - 189.79, h * 0.5 - 6.48);
			ctx.rotate((-4.25 * Math.PI) / 180);
			ctx.drawImage(
				this.logoFrontImg,
				-266.573 * 0.5,
				-77.512 * 0.5,
				266.573,
				77.512,
			);
			ctx.restore();
		}

		// Monocle crow on left of MIDNIGHT logo (41:4132)
		if (this.crowsImg) {
			const cw = 101.461;
			const ch = 89.093;
			const cx = w * 0.5 - 359.27 - cw * 0.5;
			const cy = h * 0.5 + 4.55 - ch * 0.5;
			ctx.save();
			ctx.beginPath();
			ctx.rect(cx, cy, cw, ch);
			ctx.clip();
			ctx.shadowColor = 'rgba(255, 255, 255, 0.25)';
			ctx.shadowOffsetX = 1.735 * PLAID_WINDOW.scale;
			ctx.shadowOffsetY = 1.735 * PLAID_WINDOW.scale;
			ctx.shadowBlur = 0;
			ctx.drawImage(
				this.crowsImg,
				cx - 0.0428 * cw,
				cy - 0.1071 * ch,
				cw * 1.9417,
				ch * 3.182,
			);
			ctx.restore();
		}

		ctx.restore();
		this.windowTexture.needsUpdate = true;
	}

	// Expanded 950x562 flat Midnight backdrop (Figma 49:6092) with overscan bleed for parallax
	private paintPortalBg() {
		const ctx = this.bgCanvas.getContext('2d');
		if (!ctx) return;
		const w = PORTAL_DESIGN.width;
		const h = PORTAL_DESIGN.height;
		const bleed = PORTAL_BG_BLEED_PX;

		ctx.save();
		ctx.scale(PORTAL_DESIGN.scale, PORTAL_DESIGN.scale);

		ctx.fillStyle = '#f24b4b';
		ctx.fillRect(0, 0, w + bleed * 2, h + bleed * 2);
		ctx.translate(bleed, bleed);

		// Ground (49:6094, widened past the frame so horizontal parallax stays seamless)
		const groundW = 966.461 + bleed * 4;
		ctx.save();
		ctx.translate(w * 0.5 - 3.17, h * 0.5 + 424.43);
		ctx.rotate((0.89 * Math.PI) / 180);
		ctx.fillStyle = '#453b61';
		ctx.fillRect(-groundW * 0.5, -402.086 * 0.5, groundW, 402.086);
		ctx.restore();

		// Giant castle silhouette (49:6095)
		if (this.castleImg) {
			ctx.save();
			ctx.translate(w * 0.5 - 2.16, h * 0.5 + 5.38);
			ctx.rotate((0.97 * Math.PI) / 180);
			ctx.drawImage(
				this.castleImg,
				-764.871 * 0.5,
				-503.699 * 0.5,
				764.871,
				503.699,
			);
			ctx.restore();
		}

		// Rightmost spire tower (49:6096)
		if (this.towerImg) {
			ctx.drawImage(
				this.towerImg,
				w * 0.5 + 315.5 - 191.522 * 0.5,
				h * 0.5 + 5.38 - 674.817 * 0.5,
				191.522,
				674.817,
			);
		}

		ctx.restore();
		this.bgTexture.needsUpdate = true;
	}

	// Expanded 950x562 flat Midnight foreground: MIDNIGHT logo + monocle crow (Figma 49:6098)
	private paintPortalFg() {
		const ctx = this.fgCanvas.getContext('2d');
		if (!ctx) return;
		const w = PORTAL_DESIGN.width;
		const h = PORTAL_DESIGN.height;

		ctx.clearRect(0, 0, this.fgCanvas.width, this.fgCanvas.height);
		ctx.save();
		ctx.scale(PORTAL_DESIGN.scale, PORTAL_DESIGN.scale);

		// 1. MIDNIGHT logo oblique extrusion (49:6100)
		if (this.logoObliqueImg) {
			ctx.drawImage(
				this.logoObliqueImg,
				w * 0.5 + 84.6 - 557.953 * 0.5,
				h * 0.5 - 3.51 - 195.97 * 0.5,
				557.953,
				195.97,
			);
		}

		// 2. MIDNIGHT logo front face (49:6264, rotated -4.25 deg)
		if (this.logoFrontImg) {
			ctx.save();
			ctx.translate(w * 0.5 + 87.16, h * 0.5 - 7.37);
			ctx.rotate((-4.25 * Math.PI) / 180);
			ctx.drawImage(
				this.logoFrontImg,
				-547.354 * 0.5,
				-159.156 * 0.5,
				547.354,
				159.156,
			);
			ctx.restore();
		}

		// 3. Monocle crow (49:6280, cropped from crows sprite sheet with subtle white offset shadow)
		if (this.crowsImg) {
			const cw = 208.332;
			const ch = 182.938;
			const cx = w * 0.5 - 260.83 - cw * 0.5;
			const cy = h * 0.5 + 15.28 - ch * 0.5;
			ctx.save();
			ctx.beginPath();
			ctx.rect(cx, cy, cw, ch);
			ctx.clip();
			ctx.shadowColor = 'rgba(255, 255, 255, 0.25)';
			ctx.shadowOffsetX = 2.363 * PORTAL_DESIGN.scale;
			ctx.shadowOffsetY = 2.363 * PORTAL_DESIGN.scale;
			ctx.shadowBlur = 0;
			ctx.drawImage(
				this.crowsImg,
				cx - 0.0428 * cw,
				cy - 0.1071 * ch,
				cw * 1.9417,
				ch * 3.182,
			);
			ctx.restore();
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

	// Computes camera-facing score and updates the morphing mosaic mask when active
	syncCamera(
		camera: THREE.PerspectiveCamera,
		renderer: THREE.WebGLRenderer,
		transitionReveal = 0,
		/** Only the project the scroll is on may open from facing alone, so windows on other turns or orbited into view stay shut. */
		focused = true,
	) {
		this.tmpWorldCenter.copy(this.midCenterLocal);
		this.windowMesh.localToWorld(this.tmpWorldCenter);

		this.tmpWorldNormal
			.copy(this.midNormalLocal)
			.transformDirection(this.windowMesh.matrixWorld)
			.normalize();
		this.tmpToCam.subVectors(camera.position, this.tmpWorldCenter).normalize();
		const facing = this.tmpWorldNormal.dot(this.tmpToCam);
		this.lastFacing = facing;

		// Scroll-driven handoffs must not fire when the camera is orbited away from (or behind) the window.
		const scrollReveal = transitionReveal * THREE.MathUtils.smoothstep(facing, 0.75, 0.9);
		const reveal = Math.max(scrollReveal, focused ? THREE.MathUtils.smoothstep(facing, 0.915, 0.972) : 0);
		this.maskUniforms.uMaskReveal.value = reveal;
		this.portalFgMaterial.uniforms.uFgOpacity.value =
			THREE.MathUtils.smoothstep(reveal, 0.2, 0.65);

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

		renderer.getDrawingBufferSize(this.tmpBufSize);
		const bufW = Math.max(1, this.tmpBufSize.x);
		const bufH = Math.max(1, this.tmpBufSize.y);

		this.tmpWorldTop.copy(this.topMidLocal);
		this.windowMesh.localToWorld(this.tmpWorldTop);
		this.tmpWorldBot.copy(this.botMidLocal);
		this.windowMesh.localToWorld(this.tmpWorldBot);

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

		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		for (const col of this.windowSampleCols) {
			this.tmpWorldTop.copy(col.top);
			this.windowMesh.localToWorld(this.tmpWorldTop);
			this.tmpWorldNormal
				.copy(col.normal)
				.transformDirection(this.windowMesh.matrixWorld)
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
			this.windowMesh.localToWorld(this.tmpWorldBot);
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

	get isPortalInView(): boolean {
		return this.portalFgMesh.visible && isPortalMaskInView(this.maskUniforms, this.tmpBufSize);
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

		const [hit] = this.raycaster.intersectObject(this.windowMesh, false);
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
			this.windowMesh,
			this.portalBgMesh,
			this.portalFgMesh,
		]) {
			mesh.geometry.dispose();
			this.group.remove(mesh);
		}
		this.windowMaterial.dispose();
		this.portalBgMaterial.dispose();
		this.portalFgMaterial.dispose();
		this.windowTexture.dispose();
		this.bgTexture.dispose();
		this.fgTexture.dispose();
	}
}
