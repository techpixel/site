import * as THREE from 'three';
import { HORIZONS_POPOVER, type CardPopoverHover } from './card-popover';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { DVD1_WINDOW_PX } from './stripe-divider';

// Immediately after DVD1 (19 panels and a trailing 12px gap).
// - Figma 19:1072 ("PJ1"): 894x200 section housing the 878x184 rounded Hack Club Horizons banner
// - Figma 32:2970 ("Project Header"): 894x60 orange #ffa936 bar with 4px black border sitting
//   directly above PJ1, rising smoothly out of the top edge of the ribbon as PJ1 enters view.
export const PJ1_LEFT_PX = DVD1_WINDOW_PX.maxX + 12;
export const PJ1_WIDTH_PX = 894;
const PROJECT_URL = 'https://hack.club/horizons';
const PROJECT_LABEL = 'Hack Club Horizons ↗';

const BANNER = {
	left: PJ1_LEFT_PX + 8,
	top: 8,
	width: 878,
	height: 184,
	radius: 8,
	scale: 2,
} as const;

const HEADER = {
	left: PJ1_LEFT_PX,
	// Bottom 4px border overlaps the top 4px of the black ribbon so there is zero seam
	top: -(60 - 4),
	width: PJ1_WIDTH_PX,
	height: 60,
	borderWidth: 4,
	scale: 2,
	fontFamily: 'Allo',
	fontUrl: '/fonts/allo-medium.otf',
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Rounded-rectangle SDF clip matching Figma 19:1666 (878x184, 8px radius)
const BANNER_FRAG_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uSize;
uniform float uRadius;
varying vec2 vUv;

void main() {
	vec2 px = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);
	vec2 halfSize = uSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uRadius);
	float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
	float aa = max(fwidth(dist), 0.5);
	float alpha = 1.0 - smoothstep(-aa, aa, dist);
	if (alpha < 0.01) discard;

	vec3 rgb = texture2D(uMap, vUv).rgb;
	gl_FragColor = vec4(rgb, alpha);
}
`;

// Rises upward out from behind the top edge of the ribbon (vUv.y = 0 at ribbon top, 1 at header top)
const HEADER_FRONT_FRAG_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uRise;
varying vec2 vUv;

void main() {
	if (uRise <= 0.001) discard;
	float srcV = vUv.y + (1.0 - uRise);
	if (srcV > 1.0) discard;
	vec3 rgb = texture2D(uMap, vec2(vUv.x, srcV)).rgb;
	gl_FragColor = vec4(rgb, 1.0);
}
`;

// Crisp white + 4px black border on the back side of the rising header (matching ScrollHintOverlay)
const HEADER_BACK_FRAG_SHADER = /* glsl */ `
uniform vec2 uSize;
uniform float uRise;
uniform float uBorder;
varying vec2 vUv;

void main() {
	if (uRise <= 0.001) discard;
	float srcV = vUv.y + (1.0 - uRise);
	if (srcV > 1.0) discard;

	vec2 px = vec2(vUv.x * uSize.x, (1.0 - srcV) * uSize.y);
	bool isBorder =
		px.x < uBorder ||
		px.x > uSize.x - uBorder ||
		px.y < uBorder ||
		px.y > uSize.y - uBorder;
	gl_FragColor = vec4(isBorder ? vec3(0.0) : vec3(1.0), 1.0);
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

function buildStripGeometry(
	sampler: OutwardSurfaceSampler,
	leftPx: number,
	topPx: number,
	widthPx: number,
	heightPx: number,
	radialThickness: number,
	faceHeight: number,
	surfaceOffsetDelta: number,
	flipWinding: boolean,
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
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + surfaceOffsetDelta;

		const yTop = halfB - (topPx / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot = halfB - ((topPx + heightPx) / RIBBON_HEIGHT_PX) * faceHeight;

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
			if (flipWinding) {
				positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
				uvs.push(ua, va, uc, vc, ub, vb);
			} else {
				positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
				uvs.push(ua, va, ub, vb, uc, vc);
			}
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

// Draws the subtle tilted checkerboard & mini-checker clusters from Figma 19:1668
function drawBackgroundCheckers(ctx: CanvasRenderingContext2D) {
	ctx.save();
	ctx.fillStyle = '#f3e8d8';
	ctx.fillRect(0, 0, BANNER.width, BANNER.height);

	// 1. Large tilted checkerboard (-34.59 deg, 234.55px cells)
	ctx.save();
	ctx.translate(BANNER.width * 0.5, BANNER.height * 0.5);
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

	// 2. Small rotated mini-checker clusters matching bottom-center & right details of Figma 19:1072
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

	ctx.restore();
}

export class Pj1HorizonsOverlay {
	readonly group = new THREE.Group();
	readonly bannerMesh: THREE.Mesh;
	private readonly headerFrontMesh: THREE.Mesh;
	private readonly headerBackMesh: THREE.Mesh;
	private readonly hitTargets: THREE.Object3D[] = [];
	private readonly bannerCanvas: HTMLCanvasElement;
	private readonly bannerTexture: THREE.CanvasTexture;
	private readonly bannerMaterial: THREE.ShaderMaterial;
	private readonly headerCanvas: HTMLCanvasElement;
	private readonly headerTexture: THREE.CanvasTexture;
	private readonly headerFrontMaterial: THREE.ShaderMaterial;
	private readonly headerBackMaterial: THREE.ShaderMaterial;
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly bottomMidLocal: THREE.Vector3;
	private readonly anchorVec = new THREE.Vector3();
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private iconImg: HTMLImageElement | null = null;
	private logoImg: HTMLImageElement | null = null;
	private mascotsImg: HTMLImageElement | null = null;
	private fontReady = false;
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

		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);

		// 1. PJ1 Horizons banner (Figma 19:1072)
		this.bannerCanvas = document.createElement('canvas');
		this.bannerCanvas.width = Math.round(BANNER.width * BANNER.scale);
		this.bannerCanvas.height = Math.round(BANNER.height * BANNER.scale);
		this.bannerTexture = makeCanvasTexture(this.bannerCanvas, maxAnisotropy);

		this.bannerMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: BANNER_FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uMap: { value: this.bannerTexture },
				uSize: { value: new THREE.Vector2(BANNER.width, BANNER.height) },
				uRadius: { value: BANNER.radius },
			},
		});

		const bannerGeo = buildStripGeometry(
			initialSampler,
			BANNER.left,
			BANNER.top,
			BANNER.width,
			BANNER.height,
			radialThickness,
			faceHeight,
			0.0024,
			false,
		);
		this.bannerMesh = new THREE.Mesh(bannerGeo, this.bannerMaterial);
		this.bannerMesh.renderOrder = 0.5;

		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const bannerStart = BANNER.left * worldPerPx;
		const bannerEnd = Math.min(
			initialSampler.totalOutwardLength,
			bannerStart + BANNER.width * worldPerPx,
		);
		const bannerMid = initialSampler.sampleAtOutwardArc((bannerStart + bannerEnd) * 0.5);
		const bannerBottom = faceHeight * 0.5 - (BANNER.top + BANNER.height) * worldPerPx;
		this.bottomMidLocal = bannerMid.center.clone()
			.addScaledVector(bannerMid.U, radialThickness * 0.5 + 0.0024)
			.addScaledVector(bannerMid.upDir, bannerBottom);

		// 2. Project Header bar directly above PJ1 (Figma 32:2970)
		this.headerCanvas = document.createElement('canvas');
		this.headerCanvas.width = Math.round(HEADER.width * HEADER.scale);
		this.headerCanvas.height = Math.round(HEADER.height * HEADER.scale);
		this.headerTexture = makeCanvasTexture(this.headerCanvas, maxAnisotropy);

		const initRise = this.reducedMotion ? 1 : 0;

		this.headerFrontMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: HEADER_FRONT_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: {
				uMap: { value: this.headerTexture },
				uRise: { value: initRise },
			},
		});

		this.headerBackMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: HEADER_BACK_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: {
				uSize: { value: new THREE.Vector2(HEADER.width, HEADER.height) },
				uRise: { value: initRise },
				uBorder: { value: HEADER.borderWidth },
			},
		});

		const headerFrontGeo = buildStripGeometry(
			initialSampler,
			HEADER.left,
			HEADER.top,
			HEADER.width,
			HEADER.height,
			radialThickness,
			faceHeight,
			0.0014,
			false,
		);
		const headerBackGeo = buildStripGeometry(
			initialSampler,
			HEADER.left,
			HEADER.top,
			HEADER.width,
			HEADER.height,
			radialThickness,
			faceHeight,
			0.0006,
			true,
		);

		this.headerFrontMesh = new THREE.Mesh(
			headerFrontGeo,
			this.headerFrontMaterial,
		);
		this.headerBackMesh = new THREE.Mesh(
			headerBackGeo,
			this.headerBackMaterial,
		);
		this.headerFrontMesh.renderOrder = 0.4;
		this.headerBackMesh.renderOrder = 0.4;

		this.group.add(this.bannerMesh, this.headerFrontMesh, this.headerBackMesh);
		this.hitTargets.push(this.bannerMesh, this.headerFrontMesh);

		this.paintBanner();
		this.paintHeader();
		void this.loadAssets();
	}

	private async loadAssets() {
		const fontPromise = (async () => {
			try {
				if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
					const face = new FontFace(HEADER.fontFamily, `url(${HEADER.fontUrl})`, {
						weight: '500',
						style: 'normal',
					});
					const loaded = await face.load();
					document.fonts.add(loaded);
					this.fontReady = true;
				}
			} catch {
				try {
					await document.fonts?.load(`500 24px "${HEADER.fontFamily}"`);
					this.fontReady = true;
				} catch {
					// Fallback font already drawn
				}
			}
		})();

		const [icon, logo, mascots] = await Promise.all([
			loadImage('/images/horizons-icon.svg'),
			loadImage('/images/horizons-logo.svg'),
			loadImage('/images/horizons-mascots.png'),
			fontPromise,
		]);

		if (this.disposed) return;
		this.iconImg = icon;
		this.logoImg = logo;
		this.mascotsImg = mascots;
		this.paintBanner();
		this.paintHeader();
		this.onUpdate?.();
	}

	private paintBanner() {
		const ctx = this.bannerCanvas.getContext('2d');
		if (!ctx) return;

		ctx.save();
		ctx.scale(BANNER.scale, BANNER.scale);

		// 1. Warm cream background + subtle rotated checkerboards (Figma 19:1668)
		drawBackgroundCheckers(ctx);

		// 2. Diagonal 3-stripe ribbon (Figma 19:1663: #FFA936, #F86D95, #46467C at -11.61 deg)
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

		// 3. "HACK CLUB HORIZONS" wordmark (Figma 19:1664: centered at x=253, y=92.28, 445.91 x 98.09)
		if (this.logoImg) {
			ctx.drawImage(this.logoImg, 30.05, 43.24, 445.91, 98.09);
		}

		// 4. Mascots pinned to right edge (Figma 19:1661: x=775, y=0, 109.19 x 183.69)
		if (this.mascotsImg) {
			ctx.drawImage(this.mascotsImg, 775, 0, 109.19, 183.69);
		}

		ctx.restore();
		this.bannerTexture.needsUpdate = true;
	}

	private paintHeader() {
		const ctx = this.headerCanvas.getContext('2d');
		if (!ctx) return;

		ctx.save();
		ctx.scale(HEADER.scale, HEADER.scale);

		// Orange background + 4px solid black border (Figma 32:2970)
		ctx.fillStyle = '#ffa936';
		ctx.fillRect(0, 0, HEADER.width, HEADER.height);

		const b = HEADER.borderWidth;
		ctx.strokeStyle = '#000000';
		ctx.lineWidth = b;
		ctx.strokeRect(b * 0.5, b * 0.5, HEADER.width - b, HEADER.height - b);

		// 36x36 H badge icon at (12, 12) (Figma 32:2981)
		if (this.iconImg) {
			ctx.drawImage(this.iconImg, 12, 12, 36, 36);
		}

		// "Hack Club Horizons ↗" at x=56, vertically centered (Figma 32:2980)
		ctx.fillStyle = '#000000';
		ctx.font = this.fontReady
			? `500 24px "${HEADER.fontFamily}", -apple-system, BlinkMacSystemFont, sans-serif`
			: '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'left';
		ctx.fillText(PROJECT_LABEL, 56, 31);

		ctx.restore();
		this.headerTexture.needsUpdate = true;
	}

	setRise(progress: number) {
		if (this.disposed || this.reducedMotion) return;
		this.headerFrontMaterial.uniforms.uRise.value = progress;
		this.headerBackMaterial.uniforms.uRise.value = progress;
	}

	private hitTest(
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

		const headerRise: number = this.headerFrontMaterial.uniforms.uRise.value;
		const hit = this.raycaster.intersectObjects(this.hitTargets, false).find(({ object, uv }) =>
			object === this.bannerMesh || (headerRise > 0.001 && uv !== undefined && uv.y <= headerRise),
		);
		if (!hit) return false;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return !(occluder && occluder.distance < hit.distance - 1e-4);
	}

	handlePointerMove(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): CardPopoverHover | null {
		if (!this.hitTest(clientX, clientY, canvas, camera, occluders)) return null;

		const rect = canvas.getBoundingClientRect();
		this.anchorVec.copy(this.bottomMidLocal);
		this.bannerMesh.localToWorld(this.anchorVec);
		this.anchorVec.project(camera);

		return {
			id: 'horizons',
			anchorX: rect.left + (this.anchorVec.x * 0.5 + 0.5) * rect.width,
			anchorY: rect.top + (-this.anchorVec.y * 0.5 + 0.5) * rect.height,
			popover: HORIZONS_POPOVER,
		};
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
		this.bannerMesh.geometry.dispose();
		this.bannerMaterial.dispose();
		this.bannerTexture.dispose();
		this.headerFrontMesh.geometry.dispose();
		this.headerBackMesh.geometry.dispose();
		this.headerFrontMaterial.dispose();
		this.headerBackMaterial.dispose();
		this.headerTexture.dispose();
		this.group.remove(
			this.bannerMesh,
			this.headerFrontMesh,
			this.headerBackMesh,
		);
	}
}
