import * as THREE from 'three';

export const RIBBON_HEIGHT_PX = 200;
export const PH1_WIDTH_PX = 1705;
export const PH2_SECTION_PX = {
	left: PH1_WIDTH_PX,
	right: PH1_WIDTH_PX + 1705,
} as const;
export const PH3_CARDS_WIDTH_PX = 1348;
export const PH3_SECTION_PX = {
	left: PH2_SECTION_PX.right,
	right: PH2_SECTION_PX.right + 1772,
} as const;
export const PH3_PAPERS_WIDTH_PX = PH3_SECTION_PX.right - PH3_SECTION_PX.left - PH3_CARDS_WIDTH_PX;
const CHUNK_WIDTH_PX = 2048;
const INTERACTIVE_SELECTOR = 'a[href], button, [data-interactive]';

export interface OutwardSurfaceSample {
	center: THREE.Vector3;
	tangent: THREE.Vector3;
	U: THREE.Vector3;
	upDir: THREE.Vector3;
	forwardIsRight: boolean;
}

export interface OutwardSurfaceSampler {
	totalOutwardLength: number;
	sampleAtOutwardArc(s: number): OutwardSurfaceSample;
}

interface RibbonSlice {
	index: number;
	startPx: number;
	widthPx: number;
	canvas: HTMLCanvasElement;
	ctx: CanvasRenderingContext2D | null;
	texture: THREE.CanvasTexture;
	material: THREE.MeshBasicMaterial;
	mesh: THREE.Mesh;
	renderVersion: number;
}

const dataUrlCache = new Map<string, Promise<string>>();

function inferMimeType(url: string, fallback: string): string {
	const clean = url.split(/[?#]/)[0].toLowerCase();
	if (clean.endsWith('.otf')) return 'font/otf';
	if (clean.endsWith('.ttf')) return 'font/ttf';
	if (clean.endsWith('.woff2')) return 'font/woff2';
	if (clean.endsWith('.woff')) return 'font/woff';
	if (clean.endsWith('.svg')) return 'image/svg+xml';
	if (clean.endsWith('.png')) return 'image/png';
	if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
	if (clean.endsWith('.webp')) return 'image/webp';
	if (clean.endsWith('.gif')) return 'image/gif';
	return fallback || 'application/octet-stream';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	const chunkSize = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
	}
	return btoa(binary);
}

function fetchAsDataUrl(url: string): Promise<string> {
	if (url.startsWith('data:')) return Promise.resolve(url);
	const resolved = new URL(url, window.location.href).href;
	const cached = dataUrlCache.get(resolved);
	if (cached) return cached;

	const promise = fetch(resolved)
		.then(async (res) => {
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const buffer = await res.arrayBuffer();
			const contentType = res.headers.get('content-type')?.split(';')[0] ?? '';
			const mime =
				contentType && contentType !== 'application/octet-stream'
					? contentType
					: inferMimeType(resolved, contentType);
			return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
		})
		.catch(() => url);

	dataUrlCache.set(resolved, promise);
	return promise;
}

async function inlineCssUrls(cssText: string): Promise<string> {
	const urlRegex = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/g;
	const urls = new Set<string>();
	let match: RegExpExecArray | null;
	while ((match = urlRegex.exec(cssText)) !== null) {
		const raw = match[2].trim();
		if (raw && !raw.startsWith('data:') && !raw.startsWith('#')) {
			urls.add(raw);
		}
	}
	if (urls.size === 0) return cssText;

	const replacements = new Map<string, string>();
	await Promise.all(
		Array.from(urls).map(async (u) => {
			replacements.set(u, await fetchAsDataUrl(u));
		}),
	);

	return cssText.replace(urlRegex, (full, _quote, raw: string) => {
		const trimmed = raw.trim();
		const inlined = replacements.get(trimmed);
		return inlined ? `url("${inlined}")` : full;
	});
}

async function serializeSourceWithInlinedImages(
	sourceEl: HTMLElement,
): Promise<string> {
	const clone = sourceEl.cloneNode(true) as HTMLElement;
	const imgs = Array.from(clone.querySelectorAll('img')).filter((img) => {
		const src = img.getAttribute('src');
		return Boolean(src && !src.startsWith('data:'));
	});

	if (imgs.length > 0) {
		await Promise.all(
			imgs.map(async (img) => {
				const src = img.getAttribute('src');
				if (!src) return;
				const dataUrl = await fetchAsDataUrl(src);
				img.setAttribute('src', dataUrl);
				img.removeAttribute('srcset');
				img.removeAttribute('loading');
			}),
		);
	}

	return new XMLSerializer().serializeToString(clone);
}

export function buildRibbonStripGeometry(
	sampler: OutwardSurfaceSampler,
	startPx: number,
	widthPx: number,
	radialThickness: number,
	faceHeight: number,
	heightPx = RIBBON_HEIGHT_PX,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / heightPx;
	const sStart = startPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(startPx + widthPx) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = widthPx > 0 ? span / (widthPx * worldPerPx) : 0;

	const subdivisions = Math.max(
		16,
		Math.min(256, Math.round(widthPx / 14)),
	);

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0015;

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
			topPts.push(base.clone().addScaledVector(sample.upDir, halfB));
			botPts.push(base.clone().addScaledVector(sample.upDir, -halfB));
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

export class HtmlRibbonRenderer {
	readonly group = new THREE.Group();
	readonly readyPromise: Promise<void>;
	private readonly renderer: THREE.WebGLRenderer;
	private readonly sourceEl: HTMLElement;
	private readonly styleEl: HTMLStyleElement | null;
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private slices: RibbonSlice[] = [];
	private totalWidthPx = 2800;
	private heightPx = RIBBON_HEIGHT_PX;
	private inlinedCssPromise: Promise<string> | null = null;
	private hoveredEl: HTMLElement | null = null;
	private disposed = false;
	private readonly onUpdate?: () => void;

	constructor(
		renderer: THREE.WebGLRenderer,
		sourceEl: HTMLElement,
		styleEl: HTMLStyleElement | null,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.renderer = renderer;
		this.sourceEl = sourceEl;
		this.styleEl = styleEl;
		this.onUpdate = onUpdate;

		const rect = sourceEl.getBoundingClientRect();
		this.totalWidthPx = Math.max(
			1,
			Math.round(sourceEl.offsetWidth || rect.width || CHUNK_WIDTH_PX),
		);
		this.heightPx = Math.max(
			1,
			Math.round(sourceEl.offsetHeight || rect.height || RIBBON_HEIGHT_PX),
		);

		this.createSlices(initialSampler, radialThickness, faceHeight);
		this.readyPromise = this.renderAllSlices();
	}

	private getInlinedCss(): Promise<string> {
		if (!this.inlinedCssPromise) {
			const rawCss = this.styleEl?.textContent ?? '';
			this.inlinedCssPromise = inlineCssUrls(rawCss);
		}
		return this.inlinedCssPromise;
	}

	private createSlices(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		const maxTexSize = this.renderer.capabilities.maxTextureSize || 4096;
		const maxAnisotropy = Math.min(
			16,
			this.renderer.capabilities.getMaxAnisotropy(),
		);

		let index = 0;
		for (let startPx = 0; startPx < this.totalWidthPx; startPx += CHUNK_WIDTH_PX) {
			const widthPx = Math.min(CHUNK_WIDTH_PX, this.totalWidthPx - startPx);
			const scale = Math.min(2, maxTexSize / widthPx);
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(widthPx * scale));
			canvas.height = Math.max(1, Math.round(this.heightPx * scale));

			const ctx = canvas.getContext('2d');
			if (ctx) {
				ctx.fillStyle = '#000000';
				ctx.fillRect(0, 0, canvas.width, canvas.height);
			}

			const texture = new THREE.CanvasTexture(canvas);
			texture.colorSpace = THREE.SRGBColorSpace;
			texture.anisotropy = maxAnisotropy;
			texture.minFilter = THREE.LinearMipmapLinearFilter;
			texture.magFilter = THREE.LinearFilter;
			texture.wrapS = THREE.ClampToEdgeWrapping;
			texture.wrapT = THREE.ClampToEdgeWrapping;

			const material = new THREE.MeshBasicMaterial({
				map: texture,
				polygonOffset: true,
				polygonOffsetFactor: 1,
				polygonOffsetUnits: 1,
			});

			const geometry = buildRibbonStripGeometry(
				sampler,
				startPx,
				widthPx,
				radialThickness,
				faceHeight,
				this.heightPx,
			);

			const mesh = new THREE.Mesh(geometry, material);
			mesh.userData = { sliceIndex: index, startPx, widthPx };
			this.group.add(mesh);

			this.slices.push({
				index,
				startPx,
				widthPx,
				canvas,
				ctx,
				texture,
				material,
				mesh,
				renderVersion: 0,
			});
			index++;
		}
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		for (const slice of this.slices) {
			slice.mesh.geometry.dispose();
			slice.mesh.geometry = buildRibbonStripGeometry(
				sampler,
				slice.startPx,
				slice.widthPx,
				radialThickness,
				faceHeight,
				this.heightPx,
			);
		}
	}

	async renderAllSlices(): Promise<void> {
		if (this.disposed) return;
		const [inlinedCss, serializedHtml] = await Promise.all([
			this.getInlinedCss(),
			serializeSourceWithInlinedImages(this.sourceEl),
		]);
		if (this.disposed) return;
		await Promise.all(
			this.slices.map((slice) =>
				this.rasterizeSlice(slice, inlinedCss, serializedHtml),
			),
		);
	}

	private async renderSlicesByIndices(indices: Set<number>): Promise<void> {
		if (this.disposed || indices.size === 0) return;
		const [inlinedCss, serializedHtml] = await Promise.all([
			this.getInlinedCss(),
			serializeSourceWithInlinedImages(this.sourceEl),
		]);
		if (this.disposed) return;
		await Promise.all(
			Array.from(indices).map((idx) => {
				const slice = this.slices[idx];
				return slice
					? this.rasterizeSlice(slice, inlinedCss, serializedHtml)
					: Promise.resolve();
			}),
		);
	}

	private async rasterizeSlice(
		slice: RibbonSlice,
		inlinedCss: string,
		serializedHtml: string,
	): Promise<void> {
		const version = ++slice.renderVersion;
		const { widthPx, startPx, canvas, ctx, texture } = slice;
		if (!ctx) return;

		const svgMarkup = [
			`<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${widthPx} ${this.heightPx}">`,
			`<foreignObject x="0" y="0" width="${widthPx}" height="${this.heightPx}">`,
			`<div xmlns="http://www.w3.org/1999/xhtml" style="width:${widthPx}px;height:${this.heightPx}px;overflow:hidden;position:relative;margin:0;padding:0;background:#000000;">`,
			`<style><![CDATA[${inlinedCss}]]></style>`,
			`<div style="position:absolute;left:${-startPx}px;top:0;">${serializedHtml}</div>`,
			`</div>`,
			`</foreignObject>`,
			`</svg>`,
		].join('');

		const img = new Image();
		const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

		await new Promise<void>((resolve) => {
			img.onload = () => resolve();
			img.onerror = () => resolve();
			img.src = dataUri;
		});

		if (this.disposed || version !== slice.renderVersion) return;

		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.fillStyle = '#000000';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
		texture.needsUpdate = true;
		this.onUpdate?.();
	}

	private hitTestBand(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): HTMLElement | null {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const [hit] = this.raycaster.intersectObjects(this.group.children, false);
		if (!hit?.uv) return null;

		const { startPx, widthPx } = hit.object.userData as {
			startPx: number;
			widthPx: number;
		};
		const target = this.findInteractiveAt(startPx + hit.uv.x * widthPx, (1 - hit.uv.y) * this.heightPx);
		if (!target) return null;

		// Only test the coil for occlusion when the ray lands on a control.
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return occluder && occluder.distance < hit.distance - 1e-4 ? null : target;
	}

	private findInteractiveAt(x: number, y: number): HTMLElement | null {
		const rootRect = this.sourceEl.getBoundingClientRect();
		const candidates = Array.from(
			this.sourceEl.querySelectorAll<HTMLElement>(INTERACTIVE_SELECTOR),
		);
		for (let i = candidates.length - 1; i >= 0; i--) {
			const el = candidates[i];
			const r = el.getBoundingClientRect();
			const left = r.left - rootRect.left;
			const top = r.top - rootRect.top;
			const right = r.right - rootRect.left;
			const bottom = r.bottom - rootRect.top;
			if (x >= left && x <= right && y >= top && y <= bottom) {
				return el;
			}
		}
		return null;
	}

	private getSliceIndicesForElement(el: HTMLElement): number[] {
		const rootRect = this.sourceEl.getBoundingClientRect();
		const r = el.getBoundingClientRect();
		const left = r.left - rootRect.left;
		const right = r.right - rootRect.left;
		const indices: number[] = [];
		for (const slice of this.slices) {
			if (right >= slice.startPx && left <= slice.startPx + slice.widthPx) {
				indices.push(slice.index);
			}
		}
		return indices;
	}

	handlePointerMove(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const nextHovered = this.hitTestBand(clientX, clientY, canvas, camera, occluders);

		if (nextHovered !== this.hoveredEl) {
			const dirtySlices = new Set<number>();
			if (this.hoveredEl) {
				this.hoveredEl.removeAttribute('data-hovered');
				for (const idx of this.getSliceIndicesForElement(this.hoveredEl)) {
					dirtySlices.add(idx);
				}
			}
			if (nextHovered) {
				nextHovered.setAttribute('data-hovered', '');
				for (const idx of this.getSliceIndicesForElement(nextHovered)) {
					dirtySlices.add(idx);
				}
			}
			this.hoveredEl = nextHovered;
			void this.renderSlicesByIndices(dirtySlices);
		}

		return this.hoveredEl !== null;
	}

	handlePointerLeave() {
		if (!this.hoveredEl) return;
		const dirtySlices = new Set<number>(
			this.getSliceIndicesForElement(this.hoveredEl),
		);
		this.hoveredEl.removeAttribute('data-hovered');
		this.hoveredEl = null;
		void this.renderSlicesByIndices(dirtySlices);
	}

	handleClick(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const target = this.hitTestBand(clientX, clientY, canvas, camera, occluders);
		if (!target) return false;
		target.click();
		return true;
	}

	dispose() {
		this.disposed = true;
		this.hoveredEl?.removeAttribute('data-hovered');
		this.hoveredEl = null;
		for (const slice of this.slices) {
			slice.mesh.geometry.dispose();
			slice.material.dispose();
			slice.texture.dispose();
			this.group.remove(slice.mesh);
		}
		this.slices = [];
	}
}
