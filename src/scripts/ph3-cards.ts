import * as THREE from 'three';
import hackClubSvg from '../assets/ph3/hackclub.svg?raw';
import purdueHackersSvg from '../assets/ph3/purdue-hackers.svg?raw';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Figma 18:837 ("PH3"): 1690x200 section immediately after PH2 (PH1=1705 + PH2=1705 = 3410)
const PH3_LEFT_PX = 3410;
const CARD_TOP_PX = 8;
const CARD_HEIGHT_PX = 184;
const CARD_RADIUS_PX = 8;
const RESUME_STRIP_HEIGHT_PX = 76;
const RESUME_TILE_HEIGHT_PX = RESUME_STRIP_HEIGHT_PX * 3; // 228px seamless 3-color loop
const RESUME_INITIAL_OFFSET_PX = 21; // Matches Figma 18:1023 (top pink strip starts at y = -21)
const RESUME_SCROLL_SPEED_PX_S = 34; // Calm upward tiling (~2.2s per strip)
const TEXTURE_SCALE = 2;
const FONT_FAMILY = 'Allo';
const FONT_URL = '/fonts/allo-medium.otf';

interface MorphRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

interface CardSpec {
	id: 'hackclub' | 'purduehackers' | 'resume';
	label: string;
	href: string;
	leftInPh3: number;
	width: number;
	// Optional GPU morph from centered large logo (18:858 / 18:1041) -> full card (18:837)
	morph?: {
		logoStart: MorphRect;
		logoEnd: MorphRect;
		logoTexW: number;
		logoTexH: number;
		// Scroll angle range (rad) where this card morphs as it rotates into front-center view
		startRad: number;
		endRad: number;
	};
}

const CARDS: CardSpec[] = [
	{
		id: 'hackclub',
		label: 'Hack Club',
		href: 'https://hackclub.com',
		leftInPh3: 8,
		width: 656,
		morph: {
			// Figma 18:858 (18:859) -> Figma 18:840 (18:856)
			logoStart: { x: 201, y: 47, w: 254, h: 89 },
			logoEnd: { x: 17, y: 19, w: 124, h: 43.423 },
			logoTexW: 512,
			logoTexH: 180,
			startRad: 1.92,
			endRad: 2.44,
		},
	},
	{
		id: 'purduehackers',
		label: 'Purdue Hackers',
		href: 'https://purduehackers.com',
		leftInPh3: 684,
		width: 656,
		morph: {
			// Figma 18:1041 (18:1042) -> Figma 18:855 (18:861)
			logoStart: { x: 270, y: 34, w: 116, h: 116 },
			logoEnd: { x: 19, y: 17, w: 43, h: 43 },
			logoTexW: 256,
			logoTexH: 256,
			startRad: 2.5,
			endRad: 3.02,
		},
	},
	{
		id: 'resume',
		label: 'Resume',
		href: '/resume.pdf',
		leftInPh3: 1360,
		width: 322,
	},
];

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Infinite upward-tiling SDF rounded-rect shader for the Resume card (Figma 18:1023)
const RESUME_FRAG_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uSize;
uniform float uRadius;
uniform float uTileHeight;
uniform float uScrollPx;
varying vec2 vUv;

void main() {
	vec2 px = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);
	vec2 halfSize = uSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uRadius);
	float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
	float aa = max(fwidth(dist), 0.5);
	float alpha = 1.0 - smoothstep(-aa, aa, dist);
	if (alpha < 0.01) discard;

	// Continuous unwrapped V with RepeatWrapping gives seamless mipmapped upward tiling
	float tileV = 1.0 - (px.y + uScrollPx) / uTileHeight;
	vec4 tex = texture2D(uMap, vec2(vUv.x, tileV));
	gl_FragColor = vec4(tex.rgb, alpha);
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

	// Stage 1 (uMorph 0.00 -> 0.50): logo scales down & glides cleanly into top-left header
	float logoRaw = clamp(uMorph / 0.5, 0.0, 1.0);
	float logoEase = logoRaw < 0.5
		? 4.0 * logoRaw * logoRaw * logoRaw
		: 1.0 - pow(-2.0 * logoRaw + 2.0, 3.0) * 0.5;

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

	// Stage 2 (uMorph 0.52 -> 1.00): after logo settles (zero overlap),
	// body copy (y < 128) slides in from the left while the bottom-right "↗" arrow (y >= 128) fades in place
	float textRaw = clamp((uMorph - 0.52) / 0.48, 0.0, 1.0);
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
): THREE.BufferGeometry {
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

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0024;

		const yTop = halfB - (CARD_TOP_PX / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB -
			((CARD_TOP_PX + CARD_HEIGHT_PX) / RIBBON_HEIGHT_PX) * faceHeight;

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

export class Ph3CardsOverlay {
	readonly group = new THREE.Group();
	readonly resumeMesh: THREE.Mesh;
	private readonly entries: CardEntry[] = [];
	private readonly resumeMaterial: THREE.ShaderMaterial;
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly noiseCanvas: HTMLCanvasElement;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private hackClubImg: HTMLImageElement | null = null;
	private purdueHackersImg: HTMLImageElement | null = null;
	private resumeScrollPx = RESUME_INITIAL_OFFSET_PX;
	private lastResumeNow = -Infinity;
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

		let resumeMeshRef: THREE.Mesh | null = null;
		let resumeMatRef: THREE.ShaderMaterial | null = null;

		for (const spec of CARDS) {
			const isResume = spec.id === 'resume';
			const bgCanvas = document.createElement('canvas');
			bgCanvas.width = Math.round(spec.width * TEXTURE_SCALE);
			bgCanvas.height = Math.round(
				(isResume ? RESUME_TILE_HEIGHT_PX : CARD_HEIGHT_PX) * TEXTURE_SCALE,
			);
			const bgTexture = makeCanvasTexture(bgCanvas, maxAnisotropy);
			if (isResume) {
				bgTexture.wrapT = THREE.RepeatWrapping;
			}

			let material: THREE.ShaderMaterial;
			let logoCanvas: HTMLCanvasElement | undefined;
			let logoTexture: THREE.CanvasTexture | undefined;
			let textCanvas: HTMLCanvasElement | undefined;
			let textTexture: THREE.CanvasTexture | undefined;

			if (spec.morph) {
				logoCanvas = document.createElement('canvas');
				logoCanvas.width = spec.morph.logoTexW;
				logoCanvas.height = spec.morph.logoTexH;
				logoTexture = makeCanvasTexture(logoCanvas, maxAnisotropy);

				textCanvas = document.createElement('canvas');
				textCanvas.width = Math.round(spec.width * TEXTURE_SCALE);
				textCanvas.height = Math.round(CARD_HEIGHT_PX * TEXTURE_SCALE);
				textTexture = makeCanvasTexture(textCanvas, maxAnisotropy);

				const { logoStart, logoEnd } = spec.morph;
				material = new THREE.ShaderMaterial({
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
						uMorph: { value: this.reducedMotion ? 1 : 0 },
					},
				});
			} else {
				material = new THREE.ShaderMaterial({
					vertexShader: VERT_SHADER,
					fragmentShader: RESUME_FRAG_SHADER,
					transparent: true,
					depthWrite: false,
					uniforms: {
						uMap: { value: bgTexture },
						uSize: { value: new THREE.Vector2(spec.width, CARD_HEIGHT_PX) },
						uRadius: { value: CARD_RADIUS_PX },
						uTileHeight: { value: RESUME_TILE_HEIGHT_PX },
						uScrollPx: { value: RESUME_INITIAL_OFFSET_PX },
					},
				});
				resumeMatRef = material;
			}

			const geometry = buildCardGeometry(
				initialSampler,
				PH3_LEFT_PX + spec.leftInPh3,
				spec.width,
				radialThickness,
				faceHeight,
			);
			const mesh = new THREE.Mesh(geometry, material);
			mesh.renderOrder = 0.5;
			if (isResume) {
				resumeMeshRef = mesh;
			}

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
			};
			mesh.userData = { cardEntry: entry };
			this.entries.push(entry);
			this.group.add(mesh);
		}

		this.resumeMesh = resumeMeshRef!;
		this.resumeMaterial = resumeMatRef!;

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
			} else if (entry.spec.id === 'purduehackers') {
				this.paintPurdueHackers(entry);
			} else {
				this.paintResume(entry);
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

	private paintResume(entry: CardEntry) {
		const ctx = entry.bgCanvas.getContext('2d');
		if (!ctx) return;

		ctx.save();
		ctx.scale(TEXTURE_SCALE, TEXTURE_SCALE);

		// Seamless 3-strip vertical tile (3 x 76px = 228px) matching Figma 18:1023
		const strips = [
			{ top: 0, bg: '#eb8996' }, // --c2 pink
			{ top: RESUME_STRIP_HEIGHT_PX, bg: '#4f7995' }, // --c3 slate blue
			{ top: RESUME_STRIP_HEIGHT_PX * 2, bg: '#f8bdaf' }, // --c1 peach
		];

		for (const strip of strips) {
			ctx.save();
			ctx.beginPath();
			ctx.rect(0, strip.top, entry.spec.width, RESUME_STRIP_HEIGHT_PX);
			ctx.clip();

			ctx.fillStyle = strip.bg;
			ctx.fillRect(0, strip.top, entry.spec.width, RESUME_STRIP_HEIGHT_PX);

			ctx.fillStyle = '#ffffff';
			ctx.textAlign = 'left';
			ctx.textBaseline = 'middle';

			ctx.font = this.getFont(65.185);
			ctx.fillText('Resume', 10, strip.top + RESUME_STRIP_HEIGHT_PX * 0.5 + 2);

			ctx.font = this.getFont(48);
			ctx.fillText('↗', 273, strip.top + RESUME_STRIP_HEIGHT_PX * 0.5);

			ctx.restore();
		}

		ctx.restore();
		entry.bgTexture.needsUpdate = true;
	}

	needsAnimation(resumeVisible: boolean): boolean {
		return !this.disposed && !this.reducedMotion && resumeVisible;
	}

	update(now: number, resumeVisible: boolean): boolean {
		if (this.disposed || this.reducedMotion || !resumeVisible) {
			this.lastResumeNow = -Infinity;
			return false;
		}

		const dt =
			this.lastResumeNow >= 0
				? Math.min(Math.max(0, (now - this.lastResumeNow) / 1000), 0.033)
				: 0;
		this.lastResumeNow = now;
		if (dt <= 0) return false;

		this.resumeScrollPx =
			(this.resumeScrollPx + dt * RESUME_SCROLL_SPEED_PX_S) %
			RESUME_TILE_HEIGHT_PX;
		this.resumeMaterial.uniforms.uScrollPx.value = this.resumeScrollPx;
		return true;
	}

	setScrollAngle(scrollAngle: number) {
		if (this.reducedMotion || this.disposed) return;

		for (const entry of this.entries) {
			const morph = entry.spec.morph;
			if (!morph) continue;

			const raw = THREE.MathUtils.clamp(
				(scrollAngle - morph.startRad) / (morph.endRad - morph.startRad),
				0,
				1,
			);
			entry.material.uniforms.uMorph.value = raw;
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
	): string | null {
		const hit = this.hitTest(clientX, clientY, canvas, camera, occluders);
		return hit ? `${hit.spec.label} ↗` : null;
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
			entry.mesh.geometry = buildCardGeometry(
				sampler,
				PH3_LEFT_PX + entry.spec.leftInPh3,
				entry.spec.width,
				radialThickness,
				faceHeight,
			);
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
