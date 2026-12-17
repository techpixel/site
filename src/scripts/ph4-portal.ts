import * as THREE from 'three';
import {
	createHorizonsMaskUniforms,
	HORIZONS_MOSAIC_MASK_GLSL,
	PH4_MASK_COUNT,
	type HorizonsMaskUniforms,
} from './horizons-mask';

// A mini version of the PJ portals: the hovered PH4 tile morphs, as the Horizons banner does, from its
// projected screen bounds into a Bayer-dithered organic mosaic window, shaped like its video, that plays it.
// Like the PJs, each portal is one of the shared project masks: the spiral's surfaces are cut away inside it
// and its wireframe stays on top, while a screen-parallel plane draws the video behind that wireframe.
/** The grown window's longer side is this multiple of the tile's longer side, so it covers the whole tile with room for the mask's rounded, feathered edge. */
const WINDOW_SCALE = 1.8;
const PORTAL_PIXEL_PX = 4.5;
/** How long the portal waits across the gap between tiles before closing. */
const GAP_GRACE_MS = 50;
const REVEAL_PER_S = 1 / 0.2;
/** The caption appears once the portal has opened this far. */
const OPEN_ENOUGH = 0.7;
/**
 * The PJ portals are scroll-driven, but these run on a clock, where the shader's smoothstep would idle at both ends.
 * Feeding it the inverse smoothstep of an ease-out makes the morph itself ease out: it jumps off the tile and settles.
 */
const easeReveal = (t: number) => {
	const morph = 1 - (1 - t) ** 3;
	return 0.5 - Math.sin(Math.asin(1 - 2 * morph) / 3);
};
/** After the PJ backdrops (0.52) and before the depth occluders (0.54) and the wireframe edges (1). */
const PORTAL_RENDER_ORDER = 0.53;

const VERT = /* glsl */ `
void main() {
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
${HORIZONS_MOSAIC_MASK_GLSL}
uniform sampler2D uVideo;
uniform vec2 uVideoSize;

void main() {
	if (horizonsMosaicMask(gl_FragCoord.xy) < 0.5) discard;
	// Cover-fit the video to the full portal window.
	vec2 window = uMaskHalfSize * 2.0;
	float scale = max(window.x / uVideoSize.x, window.y / uVideoSize.y);
	vec2 uv = (gl_FragCoord.xy - uMaskCenter) / (uVideoSize * scale) + 0.5;
	gl_FragColor = vec4(texture2D(uVideo, clamp(uv, 0.0, 1.0)).rgb, 1.0);
}
`;

interface Mask {
	x: number;
	y: number;
	hx: number;
	hy: number;
	/** Mosaic cell size in client px. */
	cell: number;
}

interface TileBounds {
	x: number;
	y: number;
	halfWidth: number;
	halfHeight: number;
	/** Screen px per ribbon px, which sizes the mask's mosaic cells. */
	pxScale: number;
}

/** What a portal plays and says about the tile it grew from. */
export interface PortalMedia {
	video: HTMLVideoElement;
	/** What the wireframe and the header text it covers turn into through the portal: white over dark footage, black over bright. */
	headerColor: number;
	title: string;
	blurb: string;
}

/** The open portal's window in client px, for the caption that hangs under it. */
export interface PortalWindow {
	x: number;
	y: number;
	hx: number;
	hy: number;
	title: string;
	blurb: string;
}

interface Layer {
	key: object | undefined;
	media: PortalMedia | null;
	slot: number;
	reveal: number;
	target: number;
	/** Mask geometry in client px: where the tile is on screen, and the window it grows into. */
	start: Mask;
	end: Mask;
}

interface Slot {
	maskUniforms: HorizonsMaskUniforms;
	material: THREE.ShaderMaterial;
	mesh: THREE.Mesh;
}

export class Ph4Portal {
	/** The masks the shared project-mask uniforms must carry alongside the PJ ones. */
	readonly maskUniforms: HorizonsMaskUniforms[];
	private readonly slots: Slot[];
	private readonly textures = new Map<HTMLVideoElement, THREE.VideoTexture>();
	private readonly buffer = new THREE.Vector2();
	/** One portal per tile being morphed in or out; moving between tiles has both on screen at once. */
	private layers: Layer[] = [];
	private captionReady = false;
	private closeDeadline: number | null = null;

	constructor(private readonly renderer: THREE.WebGLRenderer, parent: THREE.Object3D) {
		const geometry = new THREE.PlaneGeometry(2, 2);
		this.slots = Array.from({ length: PH4_MASK_COUNT }, () => {
			const maskUniforms = createHorizonsMaskUniforms();
			const material = new THREE.ShaderMaterial({
				vertexShader: VERT,
				fragmentShader: FRAG,
				uniforms: {
					uMaskStartCenter: maskUniforms.uMaskStartCenter,
					uMaskCenter: maskUniforms.uMaskCenter,
					uMaskStartHalfSize: maskUniforms.uMaskStartHalfSize,
					uMaskHalfSize: maskUniforms.uMaskHalfSize,
					uMaskPixelSize: maskUniforms.uMaskPixelSize,
					uMaskReveal: maskUniforms.uMaskReveal,
					uVideo: { value: null },
					uVideoSize: { value: new THREE.Vector2(1, 1) },
				},
				// Transparent only so it sorts with the wireframe edges by renderOrder; it writes no depth.
				transparent: true,
				depthTest: false,
				depthWrite: false,
			});
			const mesh = new THREE.Mesh(geometry, material);
			mesh.frustumCulled = false;
			mesh.visible = false;
			mesh.renderOrder = PORTAL_RENDER_ORDER;
			parent.add(mesh);
			return { maskUniforms, material, mesh };
		});
		this.maskUniforms = this.slots.map(({ maskUniforms }) => maskUniforms);
	}

	/**
	 * Morphs the tile at `bounds` (client px) into the portal over `media`, or closes it when `bounds` is null.
	 * `tileKey` tells tiles apart: moving to another one morphs the first out while the next morphs in.
	 */
	setHover(bounds: TileBounds | null, media?: PortalMedia, tileKey?: object) {
		if (!bounds) {
			// Crossing the gap between two tiles must not close the portal.
			if (this.layers.some(({ target }) => target === 1) && this.closeDeadline === null) {
				this.closeDeadline = performance.now() + GAP_GRACE_MS;
			}
			return;
		}
		this.closeDeadline = null;
		const { start, end } = this.masksFor(bounds, media?.video ?? null);
		// Only the first tile waits, even if the pointer switches tiles mid-reveal.
		if (this.layers.some((layer) => layer.target === 1 && layer.key !== tileKey)) {
			this.captionReady = true;
		}
		const current = this.layers.find((layer) => layer.key === tileKey);
		for (const layer of this.layers) layer.target = 0;
		if (current) {
			// The same tile keeps tracking the scroll; the grown window keeps the size it opened with.
			Object.assign(current.start, start);
			current.end.x = end.x;
			current.end.y = end.y;
			current.end.cell = end.cell;
			current.target = 1;
			return;
		}
		// Reuse a free mask slot, or evict the oldest portal if both are still morphing.
		const used = new Set(this.layers.map(({ slot }) => slot));
		let slot = this.slots.findIndex((_, i) => !used.has(i));
		if (slot < 0) slot = this.layers.shift()!.slot;
		this.layers.push({ key: tileKey, media: media ?? null, slot, reveal: 0, target: 1, start, end });
	}

	/** Wait for the first preview to open, then switch captions immediately until the pointer leaves. */
	openWindow(): PortalWindow | null {
		if (!this.captionReady) return null;
		const layer = this.layers.find(({ target }) => target === 1);
		if (!layer?.media) return null;
		const { x, y, hx, hy } = layer.end;
		return { x, y, hx, hy, title: layer.media.title, blurb: layer.media.blurb };
	}

	/** How far open the portal for `key` is (0 to 1), before easing. */
	revealFor(key: object) {
		return this.layers.find((layer) => layer.key === key)?.reveal ?? 0;
	}

	/** The mask for a tile: it starts on the tile and grows into a window shaped like its video, nudged back inside the viewport. */
	private masksFor(bounds: TileBounds, video: HTMLVideoElement | null) {
		const pad = 12;
		// The window takes the footage's proportions rather than the tile's, and shrinks to fit the viewport without changing them.
		const aspect = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 1;
		const longer = Math.max(bounds.halfWidth, bounds.halfHeight) * WINDOW_SCALE;
		const wide = aspect >= 1;
		let hx = wide ? longer : longer * aspect;
		let hy = wide ? longer / aspect : longer;
		const fit = Math.min(1, (window.innerWidth / 2 - pad) / hx, (window.innerHeight / 2 - pad) / hy);
		hx *= fit;
		hy *= fit;
		// Cells scale with the ribbon like the PJ masks', and the start shape sits 1.5 cells inside the tile.
		const cell = Math.max(2, Math.round(PORTAL_PIXEL_PX * bounds.pxScale));
		const inset = cell * 1.5;
		const start: Mask = { x: bounds.x, y: bounds.y, hx: Math.max(2, bounds.halfWidth - inset), hy: Math.max(2, bounds.halfHeight - inset), cell };
		const end: Mask = {
			x: Math.min(Math.max(bounds.x, pad + hx), window.innerWidth - pad - hx),
			y: Math.min(Math.max(bounds.y, pad + hy), window.innerHeight - pad - hy),
			hx,
			hy,
			cell,
		};
		return { start, end };
	}

	private textureFor(video: HTMLVideoElement) {
		let texture = this.textures.get(video);
		if (!texture) {
			texture = new THREE.VideoTexture(video);
			this.textures.set(video, texture);
		}
		return texture;
	}

	/**
	 * Advances the reveals and updates the masks; true while any portal is on screen or animating. `boundsOf` finds
	 * where a tile is now, so every portal, including ones still closing, stays attached to its tile as the ribbon
	 * scrolls. `isMoving` closes the portals of tiles that start sliding.
	 */
	update(dt: number, boundsOf?: (key: object) => TileBounds | null, isMoving?: (key: object) => boolean): boolean {
		if (this.closeDeadline !== null && performance.now() >= this.closeDeadline) {
			this.closeDeadline = null;
			for (const layer of this.layers) layer.target = 0;
		}
		for (const layer of this.layers) {
			// A tile that starts sliding takes its portal with it, so the portal closes instead.
			if (layer.key && isMoving?.(layer.key)) layer.target = 0;
			const bounds = layer.key && boundsOf?.(layer.key);
			if (!bounds) continue;
			// The grown window keeps the size it opened with, since a tile's projected size changes as the ribbon scrolls.
			const { start, end } = this.masksFor(bounds, layer.media?.video ?? null);
			Object.assign(layer.start, start);
			layer.end.x = end.x;
			layer.end.y = end.y;
			layer.end.cell = end.cell;
		}
		const step = REVEAL_PER_S * dt;
		for (const layer of this.layers) {
			layer.reveal = layer.reveal < layer.target ? Math.min(layer.target, layer.reveal + step) : Math.max(layer.target, layer.reveal - step);
		}
		this.layers = this.layers.filter(({ reveal, target }) => reveal > 0.001 || target === 1);

		const active = this.layers.find(({ target }) => target === 1);
		this.captionReady = !!active && (this.captionReady || active.reveal >= OPEN_ENOUGH);

		// Mask coordinates are drawing-buffer pixels with the origin at the bottom left, as the PJ portals use.
		this.renderer.getDrawingBufferSize(this.buffer);
		const canvas = this.renderer.domElement.getBoundingClientRect();
		const scale = canvas.width > 0 ? this.buffer.x / canvas.width : 1;
		const bufferX = (clientX: number) => (clientX - canvas.left) * scale;
		const bufferY = (clientY: number) => this.buffer.y - (clientY - canvas.top) * scale;
		this.slots.forEach(({ maskUniforms, material, mesh }, index) => {
			const layer = this.layers.find(({ slot }) => slot === index);
			const { video, headerColor } = layer?.media ?? {};
			mesh.visible = Boolean(layer && video);
			if (!layer || !video) {
				maskUniforms.uMaskReveal.value = 0;
				return;
			}
			const { start, end } = layer;
			maskUniforms.uMaskStartCenter.value.set(bufferX(start.x), bufferY(start.y));
			maskUniforms.uMaskCenter.value.set(bufferX(end.x), bufferY(end.y));
			maskUniforms.uMaskStartHalfSize.value.set(start.hx * scale, start.hy * scale);
			maskUniforms.uMaskHalfSize.value.set(end.hx * scale, end.hy * scale);
			maskUniforms.uMaskPixelSize.value = start.cell * scale;
			maskUniforms.uMaskReveal.value = easeReveal(layer.reveal);
			maskUniforms.uMaskHeaderColor.value.set(headerColor ?? 0);
			material.uniforms.uVideo.value = this.textureFor(video);
			material.uniforms.uVideoSize.value.set(video.videoWidth || 1, video.videoHeight || 1);
			// Older (closing) portals draw first, so the opening one is on top.
			mesh.renderOrder = PORTAL_RENDER_ORDER + this.layers.indexOf(layer) * 0.001;
		});
		return this.layers.length > 0;
	}

	dispose() {
		for (const { mesh, material } of this.slots) {
			mesh.removeFromParent();
			material.dispose();
		}
		this.slots[0]?.mesh.geometry.dispose();
		for (const texture of this.textures.values()) texture.dispose();
	}
}
