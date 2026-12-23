import * as THREE from 'three';
import arenaSvg from '../assets/stickers/arena.svg?raw';
import githubSvg from '../assets/stickers/github.svg?raw';
import xOuterSvg from '../assets/stickers/x-outer.svg?raw';
import xInnerSvg from '../assets/stickers/x-inner.svg?raw';
import xMarkSvg from '../assets/stickers/x-mark.svg?raw';
import linkedinSvg from '../assets/stickers/linkedin.svg?raw';
import {
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

const TEXTURE_SCALE = 3;
const HIT_ALPHA = 24; // Texture alpha (0-255) from which a pixel counts as sticker
const HOVER_SCALE = 1.07;
const HOVER_SECONDS = 0.35;
// Stickers turned further away than this (cosine of the angle to the camera, about 70°) can't be hovered or clicked.
const MIN_FACING = 0.35;
// easeOutBack's overshoot. The usual 1.7 passes the target by 10%, well under 1px at this scale; 3 passes it by 25%.
const HOVER_BACK = 3;
const easeOutBack = (t: number) =>
	1 + (HOVER_BACK + 1) * (t - 1) ** 3 + HOVER_BACK * (t - 1) ** 2;
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;

interface StickerLayer {
	svg: string;
	x: number; // Offset from sticker center in unrotated local px
	y: number;
	w: number;
	h: number;
}

interface StickerSpec {
	id: string;
	label: string;
	href: string;
	cx: number; // Center X inside PH2 (0..1705)
	cy: number; // Center Y inside PH2 (0..200)
	boxW: number; // Quad width in ribbon px (with bleed margin for stroke/rotation)
	boxH: number; // Quad height in ribbon px
	rotationDeg: number;
	layers: StickerLayer[];
}

// Exact positions, rotations, and die-cut layers from Figma 17:635 ("PH2")
const STICKERS: StickerSpec[] = [
	{
		id: 'arena',
		label: 'Are.na',
		href: 'https://www.are.na/manitej-b',
		cx: 226 + 146.697 * 0.5,
		cy: 18 + 95.168 * 0.5,
		boxW: 172,
		boxH: 118,
		rotationDeg: 0,
		layers: [
			{
				svg: arenaSvg,
				x: -154.879 * 0.5,
				y: -100.94 * 0.5,
				w: 154.879,
				h: 100.94,
			},
		],
	},
	{
		id: 'github',
		label: 'GitHub',
		href: 'https://github.com/techpixel',
		cx: 542 + 106.13 * 0.5,
		cy: 64 + 106.13 * 0.5,
		boxW: 136,
		boxH: 138,
		rotationDeg: 3.63,
		layers: [
			{
				svg: githubSvg,
				x: -56,
				y: -56,
				w: 112,
				h: 115,
			},
		],
	},
	{
		id: 'x',
		label: 'X',
		href: 'https://x.com/manitejb',
		cx: 937 + 114.148 * 0.5,
		cy: 18 + 114.148 * 0.5,
		boxW: 144,
		boxH: 144,
		rotationDeg: 8.82,
		layers: [
			{ svg: xOuterSvg, x: -56, y: -56, w: 112, h: 112 },
			{ svg: xInnerSvg, x: -54, y: -54, w: 108, h: 108 },
			{ svg: xMarkSvg, x: 14.45 - 50, y: 16.99 - 50, w: 71.686, h: 65.252 },
		],
	},
	{
		id: 'linkedin',
		label: 'LinkedIn',
		href: 'https://www.linkedin.com/in/manitej-boorgu-739370232',
		cx: 1312 + 114.592 * 0.5,
		cy: 54 + 114.592 * 0.5,
		boxW: 144,
		boxH: 144,
		rotationDeg: -9.12,
		layers: [
			{
				svg: linkedinSvg,
				x: -56,
				y: -56,
				w: 112,
				h: 112,
			},
		],
	},
];

interface StickerEntry {
	spec: StickerSpec;
	mesh: THREE.Mesh;
	material: THREE.MeshBasicMaterial;
	texture: THREE.CanvasTexture;
	alphaWidth: number;
	alphaHeight: number;
	alphaData: Uint8ClampedArray | null;
	pivot: THREE.Vector3; // Sticker center on the ribbon surface; the hover scales about it
	normal: THREE.Vector3; // Straight out from the surface there
	hover: number; // Eased 0 (rest) to 1 (HOVER_SCALE)
	hoverFrom: number; // `hover` when the current ease began
	hoverT: number; // Progress of the current ease, 0 to 1
}

function loadSvgImage(svgRaw: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgRaw)}`;
	});
}

/** Makes see-through holes enclosed by the sticker (the diamond in Are.na's mark) count as sticker for hit-testing. */
function fillHoles(data: Uint8ClampedArray, width: number, height: number) {
	const outside = new Uint8Array(width * height);
	const stack: number[] = [];
	const visit = (x: number, y: number) => {
		if (x < 0 || y < 0 || x >= width || y >= height) return;
		const i = y * width + x;
		if (outside[i] || data[i * 4 + 3] >= HIT_ALPHA) return;
		outside[i] = 1;
		stack.push(i);
	};
	for (let x = 0; x < width; x++) {
		visit(x, 0);
		visit(x, height - 1);
	}
	for (let y = 0; y < height; y++) {
		visit(0, y);
		visit(width - 1, y);
	}
	for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
		const x = i % width;
		const y = (i - x) / width;
		visit(x - 1, y);
		visit(x + 1, y);
		visit(x, y - 1);
		visit(x, y + 1);
	}
	for (let i = 0; i < outside.length; i++) {
		if (!outside[i]) data[i * 4 + 3] = 255;
	}
}

// Sits slightly proud of Ph2ArrowsOverlay (halfA + 0.0024)
const stickerSurfaceOffset = (radialThickness: number) =>
	radialThickness * 0.5 + 0.0044;

function stickerHoverFrame(
	sampler: OutwardSurfaceSampler,
	spec: StickerSpec,
	radialThickness: number,
	faceHeight: number,
): Pick<StickerEntry, 'pivot' | 'normal'> {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sample = sampler.sampleAtOutwardArc(
		(PH2_SECTION_PX.left + spec.cx) * worldPerPx,
	);
	return {
		pivot: sample.center
			.clone()
			.addScaledVector(sample.U, stickerSurfaceOffset(radialThickness))
			.addScaledVector(sample.upDir, faceHeight * 0.5 - spec.cy * worldPerPx),
		normal: sample.U.clone(),
	};
}

function buildStickerGeometry(
	sampler: OutwardSurfaceSampler,
	spec: StickerSpec,
	radialThickness: number,
	faceHeight: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const leftPx = PH2_SECTION_PX.left + spec.cx - spec.boxW * 0.5;
	const topPx = spec.cy - spec.boxH * 0.5;

	const sStart = leftPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(leftPx + spec.boxW) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (spec.boxW * worldPerPx);
	const subdivisions = 16;

	const halfB = faceHeight * 0.5;
	const surfaceOffset = stickerSurfaceOffset(radialThickness);

	const yTop = halfB - (topPx / RIBBON_HEIGHT_PX) * faceHeight;
	const yBot = halfB - ((topPx + spec.boxH) / RIBBON_HEIGHT_PX) * faceHeight;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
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

export class SocialStickersOverlay {
	readonly group = new THREE.Group();
	private readonly entries: StickerEntry[] = [];
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly onUpdate?: () => void;
	private hovered: StickerEntry | null = null;
	private readonly reducedMotion = window.matchMedia(
		'(prefers-reduced-motion: reduce)',
	).matches;
	private disposed = false;

	constructor(
		renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;

		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);

		for (const spec of STICKERS) {
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(spec.boxW * TEXTURE_SCALE);
			canvas.height = Math.round(spec.boxH * TEXTURE_SCALE);

			const texture = new THREE.CanvasTexture(canvas);
			texture.colorSpace = THREE.SRGBColorSpace;
			texture.anisotropy = maxAnisotropy;
			texture.minFilter = THREE.LinearMipmapLinearFilter;
			texture.magFilter = THREE.LinearFilter;
			texture.wrapS = THREE.ClampToEdgeWrapping;
			texture.wrapT = THREE.ClampToEdgeWrapping;

			const material = new THREE.MeshBasicMaterial({
				map: texture,
				transparent: true,
				alphaTest: 0.02,
				depthWrite: false,
			});

			const geometry = buildStickerGeometry(
				initialSampler,
				spec,
				radialThickness,
				faceHeight,
			);
			const mesh = new THREE.Mesh(geometry, material);
			mesh.renderOrder = 0.7;

			const entry: StickerEntry = {
				spec,
				mesh,
				material,
				texture,
				alphaWidth: canvas.width,
				alphaHeight: canvas.height,
				alphaData: null,
				...stickerHoverFrame(
					initialSampler,
					spec,
					radialThickness,
					faceHeight,
				),
				hover: 0,
				hoverFrom: 0,
				hoverT: 1,
			};
			mesh.userData = { stickerEntry: entry };
			this.entries.push(entry);
			this.group.add(mesh);

			void this.rasterizeSticker(entry, canvas);
		}
	}

	private async rasterizeSticker(
		entry: StickerEntry,
		canvas: HTMLCanvasElement,
	) {
		const imgs = await Promise.all(
			entry.spec.layers.map((layer) => loadSvgImage(layer.svg)),
		);
		if (this.disposed) return;

		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		if (!ctx) return;

		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.save();
		ctx.scale(TEXTURE_SCALE, TEXTURE_SCALE);
		ctx.translate(entry.spec.boxW * 0.5, entry.spec.boxH * 0.5);
		ctx.rotate((entry.spec.rotationDeg * Math.PI) / 180);

		for (let i = 0; i < entry.spec.layers.length; i++) {
			const img = imgs[i];
			const layer = entry.spec.layers[i];
			if (img) {
				ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
			}
		}
		ctx.restore();

		try {
			entry.alphaData = ctx.getImageData(
				0,
				0,
				canvas.width,
				canvas.height,
			).data;
			fillHoles(entry.alphaData, canvas.width, canvas.height);
		} catch {
			entry.alphaData = null;
		}

		entry.texture.needsUpdate = true;
		this.onUpdate?.();
	}

	/** How squarely a sticker faces the camera: 1 is head-on, 0 is edge-on. */
	private facing(entry: StickerEntry, camera: THREE.Camera): number {
		const { matrixWorld } = this.group;
		const toCamera = camera
			.getWorldPosition(new THREE.Vector3())
			.sub(entry.pivot.clone().applyMatrix4(matrixWorld))
			.normalize();
		return entry.normal.clone().transformDirection(matrixWorld).dot(toCamera);
	}

	private hitTest(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): StickerEntry | null {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const hits = this.raycaster.intersectObjects(this.group.children, false);
		if (hits.length === 0) return null;

		for (const hit of hits) {
			if (!hit.uv) continue;
			const entry = (hit.object.userData as { stickerEntry?: StickerEntry })
				.stickerEntry;
			if (!entry || this.facing(entry, camera) < MIN_FACING) continue;

			// Pixel-accurate alpha mask check so transparent margins outside the die-cut outline don't trigger
			if (entry.alphaData) {
				const px = Math.min(
					entry.alphaWidth - 1,
					Math.max(0, Math.floor(hit.uv.x * entry.alphaWidth)),
				);
				const py = Math.min(
					entry.alphaHeight - 1,
					Math.max(0, Math.floor((1 - hit.uv.y) * entry.alphaHeight)),
				);
				const alpha = entry.alphaData[(py * entry.alphaWidth + px) * 4 + 3];
				if (alpha < HIT_ALPHA) continue;
			}

			// Verify the sticker isn't occluded behind the spiral
			const [occluder] = this.raycaster.intersectObjects(occluders, false);
			if (occluder && occluder.distance < hit.distance - 1e-4) {
				return null;
			}
			return entry;
		}
		return null;
	}

	handlePointerMove(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): string | null {
		const hit = this.hitTest(clientX, clientY, canvas, camera, occluders);
		this.setHovered(hit);
		return hit ? `${hit.spec.label} ↗` : null;
	}

	clearHover() {
		this.setHovered(null);
	}

	private setHovered(entry: StickerEntry | null) {
		if (this.hovered === entry) return;
		// Both the sticker left and the one entered ease on from wherever they are now.
		for (const changed of [this.hovered, entry]) {
			if (!changed) continue;
			changed.hoverFrom = changed.hover;
			changed.hoverT = 0;
		}
		this.hovered = entry;
		this.onUpdate?.();
	}

	get isAnimating(): boolean {
		return this.entries.some((entry) => entry.hoverT < 1);
	}

	/** Advances the hover eases; returns true while a sticker is still moving. */
	update(dt: number): boolean {
		if (!this.isAnimating) return false;
		for (const entry of this.entries) {
			if (entry.hoverT >= 1) continue;
			entry.hoverT = this.reducedMotion
				? 1
				: Math.min(1, entry.hoverT + dt / HOVER_SECONDS);
			// Pops in with an overshoot, settles out without one.
			const entering = entry === this.hovered;
			entry.hover = THREE.MathUtils.lerp(
				entry.hoverFrom,
				entering ? 1 : 0,
				entering ? easeOutBack(entry.hoverT) : easeOutQuart(entry.hoverT),
			);
			this.applyHover(entry);
		}
		return true;
	}

	private applyHover(entry: StickerEntry) {
		const scale = 1 + (HOVER_SCALE - 1) * entry.hover;
		entry.mesh.scale.setScalar(scale);
		entry.mesh.position.copy(entry.pivot).multiplyScalar(1 - scale);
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
			entry.mesh.geometry = buildStickerGeometry(
				sampler,
				entry.spec,
				radialThickness,
				faceHeight,
			);
			Object.assign(
				entry,
				stickerHoverFrame(sampler, entry.spec, radialThickness, faceHeight),
			);
			this.applyHover(entry);
		}
	}

	dispose() {
		this.disposed = true;
		this.hovered = null;
		for (const entry of this.entries) {
			entry.mesh.geometry.dispose();
			entry.material.dispose();
			entry.texture.dispose();
			this.group.remove(entry.mesh);
		}
		this.entries.length = 0;
	}
}
