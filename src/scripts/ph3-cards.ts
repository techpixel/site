import * as THREE from 'three';
import hackClubSvg from '../assets/ph3/hackclub.svg?raw';
import purdueHackersSvg from '../assets/ph3/purdue-hackers.svg?raw';
import {
	HACKCLUB_POPOVER,
	PURDUE_HACKERS_POPOVER,
	type CardPopoverHover,
	type CardPopoverSpec,
} from './card-popover';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { DVD1_SECTION_PX } from './stripe-divider';

const PH3_LEFT_PX = DVD1_SECTION_PX.left + DVD1_SECTION_PX.width;
export const PH3_SECTION_PX = { left: PH3_LEFT_PX, right: PH3_LEFT_PX + 1772 } as const;
export const PH3_CARDS_WIDTH_PX = 1348;
export const PH3_PAPERS_WIDTH_PX = PH3_SECTION_PX.right - PH3_SECTION_PX.left - PH3_CARDS_WIDTH_PX;

// The two experience cards at the start of PH3 (Figma 18:837).
const CARD_TOP_PX = 8;
const CARD_HEIGHT_PX = 184;
const CARD_RADIUS_PX = 8;
const TEXTURE_SCALE = 2;
const FONT_FAMILY = 'Allo';
const FONT_URL = '/fonts/allo-medium.otf';

interface MorphRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Ph3CardHover extends CardPopoverHover {
	id: CardSpec['id'];
	label: string;
}

interface CardSpec {
	id: 'hackclub' | 'purduehackers';
	label: string;
	href: string;
	leftInPh3: number;
	width: number;
	popover: CardPopoverSpec;
	// GPU morph from centered large logo (18:858 / 18:1041) -> full card (18:837)
	morph: {
		logoStart: MorphRect;
		logoEnd: MorphRect;
		logoTexW: number;
		logoTexH: number;
		// Scroll angle range (rad) where this card morphs as it rotates into front-center view
	};
}

const CARDS: CardSpec[] = [
	{
		id: 'hackclub',
		label: 'Hack Club',
		href: 'https://hackclub.com',
		leftInPh3: 8,
		width: 656,
		popover: HACKCLUB_POPOVER,
		morph: {
			// Figma 18:858 (18:859) -> Figma 18:840 (18:856)
			logoStart: { x: 201, y: 47, w: 254, h: 89 },
			logoEnd: { x: 17, y: 19, w: 124, h: 43.423 },
			logoTexW: 512,
			logoTexH: 180,
		},
	},
	{
		id: 'purduehackers',
		label: 'Purdue Hackers',
		href: 'https://purduehackers.com',
		leftInPh3: 684,
		width: 656,
		popover: PURDUE_HACKERS_POPOVER,
		morph: {
			// Figma 18:1041 (18:1042) -> Figma 18:855 (18:861)
			logoStart: { x: 270, y: 34, w: 116, h: 116 },
			logoEnd: { x: 19, y: 17, w: 43, h: 43 },
			logoTexW: 256,
			logoTexH: 256,
		},
	},
];

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// GPU morphing card shader (18:858 / 18:1041 big centered logo -> 18:837 compact logo + copy + arrow)
const MORPH_FRAG_SHADER = /* glsl */ `
uniform sampler2D uBgMap;
uniform sampler2D uLogoMap;
uniform sampler2D uTextMap;
uniform vec2 uSize;
uniform float uRadius;
uniform vec4 uLogoStart;
uniform vec4 uLogoEnd;
uniform float uMorph;
varying vec2 vUv;

void main() {
	vec2 px = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);
	vec2 halfSize = uSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uRadius);
	float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
	float aa = max(fwidth(dist), 0.5);
	float cardAlpha = 1.0 - smoothstep(-aa, aa, dist);
	if (cardAlpha < 0.01) discard;

	vec3 rgb = texture2D(uBgMap, vUv).rgb;

	// Stage 1 (uMorph 0.00 -> 0.60): gentle sine ease-in-out logo scale-down into top-left header
	float logoRaw = clamp(uMorph / 0.6, 0.0, 1.0);
	float logoEase = 0.5 - 0.5 * cos(3.14159265 * logoRaw);

	vec2 logoPos = mix(uLogoStart.xy, uLogoEnd.xy, logoEase);
	vec2 logoSize = mix(uLogoStart.zw, uLogoEnd.zw, logoEase);
	vec2 logoLocal = (px - logoPos) / logoSize;
	vec2 logoEdge = max(-logoLocal, logoLocal - 1.0);
	vec2 logoAa = max(fwidth(logoLocal) * 0.85, vec2(0.002));
	float logoBounds =
		(1.0 - smoothstep(0.0, logoAa.x, logoEdge.x)) *
		(1.0 - smoothstep(0.0, logoAa.y, logoEdge.y));
	vec4 logoSample = texture2D(
		uLogoMap,
		clamp(vec2(logoLocal.x, 1.0 - logoLocal.y), 0.0, 1.0)
	);
	rgb = mix(rgb, logoSample.rgb, logoSample.a * logoBounds);

	// Stage 2 (uMorph 0.62 -> 1.00): after logo settles (zero overlap),
	// body copy (y < 128) slides in from the left while the bottom-right "↗" arrow (y >= 128) fades in place
	float textRaw = clamp((uMorph - 0.62) / 0.38, 0.0, 1.0);
	float textEase = 1.0 - pow(1.0 - textRaw, 3.0);
	if (textEase > 0.001) {
		if (px.y < 128.0) {
			float slidePx = uSize.x * (1.0 - textEase);
			float srcX = px.x + slidePx;
			if (srcX >= 0.0 && srcX <= uSize.x) {
				vec4 textSample = texture2D(uTextMap, vec2(srcX / uSize.x, vUv.y));
				rgb = mix(rgb, textSample.rgb, textSample.a);
			}
		} else {
			vec4 arrowSample = texture2D(uTextMap, vUv);
			rgb = mix(rgb, arrowSample.rgb, arrowSample.a * textEase);
		}
	}

	gl_FragColor = vec4(rgb, cardAlpha);
}
`;

interface CardEntry {
	spec: CardSpec;
	bgCanvas: HTMLCanvasElement;
	bgTexture: THREE.CanvasTexture;
	logoCanvas?: HTMLCanvasElement;
	logoTexture?: THREE.CanvasTexture;
	textCanvas?: HTMLCanvasElement;
	textTexture?: THREE.CanvasTexture;
	material: THREE.ShaderMaterial;
	mesh: THREE.Mesh;
	bottomMidLocal: THREE.Vector3;
}

function loadSvgImage(svgRaw: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgRaw)}`;
	});
}

function drawWrappedText(
	ctx: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	maxWidth: number,
	lineHeight: number,
) {
	const words = text.split(/\s+/);
	let line = '';
	let curY = y;

	for (let i = 0; i < words.length; i++) {
		const candidate = line ? `${line} ${words[i]}` : words[i];
		if (line && ctx.measureText(candidate).width > maxWidth) {
			ctx.fillText(line, x, curY);
			line = words[i];
			curY += lineHeight;
		} else {
			line = candidate;
		}
	}
	if (line) {
		ctx.fillText(line, x, curY);
	}
}

// Deterministic fine monochrome grain canvas matching Figma 18:855's 5% noise overlay
function createNoiseCanvas(width: number, height: number): HTMLCanvasElement {
	const c = document.createElement('canvas');
	c.width = width;
	c.height = height;
	const ctx = c.getContext('2d');
	if (!ctx) return c;

	const img = ctx.createImageData(width, height);
	const data = img.data;
	let seed = 0x9e3779b9;
	for (let i = 0; i < data.length; i += 4) {
		seed = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
		seed = Math.imul(seed ^ (seed >>> 13), 0xc2b2ae35);
		const v = (seed ^ (seed >>> 16)) & 255;
		data[i] = v;
		data[i + 1] = v;
		data[i + 2] = v;
		data[i + 3] = 255;
	}
	ctx.putImageData(img, 0, 0);
	return c;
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

function buildCardGeometry(
	sampler: OutwardSurfaceSampler,
	leftPx: number,
	widthPx: number,
	radialThickness: number,
	faceHeight: number,
): { geometry: THREE.BufferGeometry; bottomMidLocal: THREE.Vector3 } {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = leftPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(leftPx + widthPx) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (widthPx * worldPerPx);
	const subdivisions = Math.max(24, Math.round(widthPx / 12));

	const positions: number[] = [];
	const uvs: number[] = [];
	const bottomMidLocal = new THREE.Vector3();

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0024;

		const yTop = halfB - (CARD_TOP_PX / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB -
			((CARD_TOP_PX + CARD_HEIGHT_PX) / RIBBON_HEIGHT_PX) * faceHeight;

		const sMid = sStart + span * 0.5;
		const midSample = sampler.sampleAtOutwardArc(sMid);
		bottomMidLocal
			.copy(midSample.center)
			.addScaledVector(midSample.U, surfaceOffset)
			.addScaledVector(midSample.upDir, yBot);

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
	return { geometry, bottomMidLocal };
}

export class Ph3CardsOverlay {
	readonly group = new THREE.Group();
	private readonly entries: CardEntry[] = [];
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly anchorVec = new THREE.Vector3();
	private readonly noiseCanvas: HTMLCanvasElement;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private hackClubImg: HTMLImageElement | null = null;
	private purdueHackersImg: HTMLImageElement | null = null;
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
		this.noiseCanvas = createNoiseCanvas(256, 128);

		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);

		for (const spec of CARDS) {
			const bgCanvas = document.createElement('canvas');
			bgCanvas.width = Math.round(spec.width * TEXTURE_SCALE);
			bgCanvas.height = Math.round(CARD_HEIGHT_PX * TEXTURE_SCALE);
			const bgTexture = makeCanvasTexture(bgCanvas, maxAnisotropy);

			const logoCanvas = document.createElement('canvas');
			logoCanvas.width = spec.morph.logoTexW;
			logoCanvas.height = spec.morph.logoTexH;
			const logoTexture = makeCanvasTexture(logoCanvas, maxAnisotropy);

			const textCanvas = document.createElement('canvas');
			textCanvas.width = Math.round(spec.width * TEXTURE_SCALE);
			textCanvas.height = Math.round(CARD_HEIGHT_PX * TEXTURE_SCALE);
			const textTexture = makeCanvasTexture(textCanvas, maxAnisotropy);

			const { logoStart, logoEnd } = spec.morph;
			const initMorph = this.reducedMotion ? 1 : 0;
			const material = new THREE.ShaderMaterial({
				vertexShader: VERT_SHADER,
				fragmentShader: MORPH_FRAG_SHADER,
				transparent: true,
				depthWrite: false,
				uniforms: {
					uBgMap: { value: bgTexture },
					uLogoMap: { value: logoTexture },
					uTextMap: { value: textTexture },
					uSize: { value: new THREE.Vector2(spec.width, CARD_HEIGHT_PX) },
					uRadius: { value: CARD_RADIUS_PX },
					uLogoStart: {
						value: new THREE.Vector4(
							logoStart.x,
							logoStart.y,
							logoStart.w,
							logoStart.h,
						),
					},
					uLogoEnd: {
						value: new THREE.Vector4(
							logoEnd.x,
							logoEnd.y,
							logoEnd.w,
							logoEnd.h,
						),
					},
					uMorph: { value: initMorph },
				},
			});

			const { geometry, bottomMidLocal } = buildCardGeometry(
				initialSampler,
				PH3_SECTION_PX.left + spec.leftInPh3,
				spec.width,
				radialThickness,
				faceHeight,
			);
			const mesh = new THREE.Mesh(geometry, material);
			mesh.renderOrder = 0.5;

			const entry: CardEntry = {
				spec,
				bgCanvas,
				bgTexture,
				logoCanvas,
				logoTexture,
				textCanvas,
				textTexture,
				material,
				mesh,
				bottomMidLocal,
			};
			mesh.userData = { cardEntry: entry };
			this.entries.push(entry);
			this.group.add(mesh);
		}

		this.paintAll();
		void this.loadAssets();
	}

	private async loadAssets() {
		const fontPromise = (async () => {
			try {
				if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
					const face = new FontFace(FONT_FAMILY, `url(${FONT_URL})`, {
						weight: '500',
						style: 'normal',
					});
					const loaded = await face.load();
					document.fonts.add(loaded);
					this.fontReady = true;
				}
			} catch {
				try {
					await document.fonts?.load(`500 20px "${FONT_FAMILY}"`);
					this.fontReady = true;
				} catch {
					// Fallback font already drawn
				}
			}
		})();

		const [hcImg, phImg] = await Promise.all([
			loadSvgImage(hackClubSvg),
			loadSvgImage(purdueHackersSvg),
			fontPromise,
		]);

		if (this.disposed) return;
		this.hackClubImg = hcImg;
		this.purdueHackersImg = phImg;
		this.paintAll();
		this.onUpdate?.();
	}

	private getFont(sizePx: number): string {
		return this.fontReady
			? `500 ${sizePx}px "${FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`
			: `500 ${sizePx}px -apple-system, BlinkMacSystemFont, sans-serif`;
	}

	private paintAll() {
		for (const entry of this.entries) {
			if (entry.spec.id === 'hackclub') {
				this.paintHackClub(entry);
			} else {
				this.paintPurdueHackers(entry);
			}
		}
	}

	private paintCardText(
		canvas: HTMLCanvasElement,
		texture: THREE.CanvasTexture,
		copy: string,
	) {
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.save();
		ctx.scale(TEXTURE_SCALE, TEXTURE_SCALE);

		ctx.fillStyle = '#ffffff';
		ctx.font = this.getFont(20);
		ctx.textBaseline = 'top';
		ctx.textAlign = 'left';
		drawWrappedText(ctx, copy, 17, 77, 622, 24);

		ctx.font = this.getFont(48);
		ctx.textBaseline = 'middle';
		ctx.fillText('↗', 610, 154);

		ctx.restore();
		texture.needsUpdate = true;
	}

	private paintLogo(
		canvas: HTMLCanvasElement,
		texture: THREE.CanvasTexture,
		img: HTMLImageElement | null,
	) {
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if (img) {
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
		}
		texture.needsUpdate = true;
	}

	private paintHackClub(entry: CardEntry) {
		const bgCtx = entry.bgCanvas.getContext('2d');
		if (bgCtx) {
			bgCtx.fillStyle = '#ec3750';
			bgCtx.fillRect(0, 0, entry.bgCanvas.width, entry.bgCanvas.height);
			entry.bgTexture.needsUpdate = true;
		}
		if (entry.logoCanvas && entry.logoTexture) {
			this.paintLogo(entry.logoCanvas, entry.logoTexture, this.hackClubImg);
		}
		if (entry.textCanvas && entry.textTexture) {
			this.paintCardText(
				entry.textCanvas,
				entry.textTexture,
				'I used to work at Hack Club, an international non-profit helping teenagers build highly technical projects.',
			);
		}
	}

	private paintPurdueHackers(entry: CardEntry) {
		const bgCtx = entry.bgCanvas.getContext('2d');
		if (bgCtx) {
			bgCtx.save();
			bgCtx.scale(TEXTURE_SCALE, TEXTURE_SCALE);

			bgCtx.fillStyle = '#1d1d1d';
			bgCtx.fillRect(0, 0, entry.spec.width, CARD_HEIGHT_PX);

			const grad = bgCtx.createLinearGradient(0, 0, 0, CARD_HEIGHT_PX);
			grad.addColorStop(0, 'rgba(125, 59, 255, 0.15)');
			grad.addColorStop(1, 'rgba(0, 0, 0, 0.15)');
			bgCtx.fillStyle = grad;
			bgCtx.fillRect(0, 0, entry.spec.width, CARD_HEIGHT_PX);

			bgCtx.globalAlpha = 0.05;
			const pattern = bgCtx.createPattern(this.noiseCanvas, 'repeat');
			if (pattern) {
				bgCtx.fillStyle = pattern;
				bgCtx.fillRect(0, 0, entry.spec.width, CARD_HEIGHT_PX);
			}

			bgCtx.restore();
			entry.bgTexture.needsUpdate = true;
		}
		if (entry.logoCanvas && entry.logoTexture) {
			this.paintLogo(
				entry.logoCanvas,
				entry.logoTexture,
				this.purdueHackersImg,
			);
		}
		if (entry.textCanvas && entry.textTexture) {
			this.paintCardText(
				entry.textCanvas,
				entry.textTexture,
				'I’m an organizer and designer for Purdue Hackers, a club for passionate makers and artists.',
			);
		}
	}

	setMorphs(hackclub: number, purduehackers: number) {
		if (this.reducedMotion || this.disposed) return;
		for (const entry of this.entries) {
			entry.material.uniforms.uMorph.value = entry.spec.id === 'hackclub' ? hackclub : purduehackers;
		}
	}

	private hitTest(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): CardEntry | null {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const [hit] = this.raycaster.intersectObjects(this.group.children, false);
		if (!hit) return null;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) {
			return null;
		}

		return (
			(hit.object.userData as { cardEntry?: CardEntry }).cardEntry ?? null
		);
	}

	handlePointerMove(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): Ph3CardHover | null {
		const hit = this.hitTest(clientX, clientY, canvas, camera, occluders);
		if (!hit) return null;

		const rect = canvas.getBoundingClientRect();
		this.anchorVec.copy(hit.bottomMidLocal);
		hit.mesh.localToWorld(this.anchorVec);
		this.anchorVec.project(camera);

		const anchorX = rect.left + (this.anchorVec.x * 0.5 + 0.5) * rect.width;
		const anchorY = rect.top + (-this.anchorVec.y * 0.5 + 0.5) * rect.height;

		return {
			id: hit.spec.id,
			label: hit.spec.label,
			anchorX,
			anchorY,
			popover: hit.spec.popover,
		};
	}

	handleClick(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const target = this.hitTest(clientX, clientY, canvas, camera, occluders);
		if (!target) return false;
		window.open(target.spec.href, '_blank', 'noopener,noreferrer');
		return true;
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		for (const entry of this.entries) {
			entry.mesh.geometry.dispose();
			const built = buildCardGeometry(
				sampler,
				PH3_SECTION_PX.left + entry.spec.leftInPh3,
				entry.spec.width,
				radialThickness,
				faceHeight,
			);
			entry.mesh.geometry = built.geometry;
			entry.bottomMidLocal.copy(built.bottomMidLocal);
		}
	}

	dispose() {
		this.disposed = true;
		for (const entry of this.entries) {
			entry.mesh.geometry.dispose();
			entry.material.dispose();
			entry.bgTexture.dispose();
			entry.logoTexture?.dispose();
			entry.textTexture?.dispose();
			this.group.remove(entry.mesh);
		}
		this.entries.length = 0;
	}
}
