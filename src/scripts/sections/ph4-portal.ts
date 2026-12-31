import * as THREE from 'three';
import {
	createHorizonsMaskUniforms,
	portalFacingGate,
	PORTAL_HOLD_OPEN,
	revealForMorph,
	stepPortalSpring,
	HORIZONS_MOSAIC_MASK_GLSL,
	PH4_MASK_COUNT,
	type HorizonsMaskUniforms,
	type PortalSpring,
} from '../horizons-mask';

// A mini version of the PJ portals: the hovered PH4 tile morphs, as the Horizons banner does, from its
// projected screen bounds into a Bayer-dithered organic mosaic window that covers the tile's box and plays its video, uncropped.
// Like the PJs, each portal is one of the shared project masks: the spiral's surfaces are cut away inside it
// and its wireframe stays on top, while a screen-parallel plane draws the video behind that wireframe.
/** How far the grown window reaches past its tile at the least, in ribbon px: just enough for the rounded, dithered edge to clear the thumbnail. */
const WINDOW_MARGIN_PX = 22;
/** The PJs' 11-cell edge is sized for a portal several times larger. */
const PORTAL_FEATHER_CELLS = 4;
const PORTAL_PIXEL_PX = 4.5;
/** How opaque the spiral's wireframe, and the header dots drawn over it, stay where the portal covers them. */
const WIREFRAME_OPACITY = 0.25;
/** The caption appears once the portal has opened this far. */
const OPEN_ENOUGH = 0.7;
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
	/** Screen px per ribbon px, which sizes the grown window's margin and the mask's mosaic cells. */
	pxScale: number;
	/** How squarely the tile faces the camera: 1 head on, 0 edge on. */
	facing: number;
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

interface Layer extends PortalSpring {
	key: object | undefined;
	media: PortalMedia | null;
	slot: number;
	target: number;
	/** Shuts the portal as its tile turns away from the camera, 0-1. */
	gate: number;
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
	private readonly playing = new Set<HTMLVideoElement>();
	private readonly buffer = new THREE.Vector2();
	/** One portal per tile being morphed in or out; moving between tiles has both on screen at once. */
	private layers: Layer[] = [];
	private captionReady = false;

	constructor(private readonly renderer: THREE.WebGLRenderer, parent: THREE.Object3D) {
		const geometry = new THREE.PlaneGeometry(2, 2);
		this.slots = Array.from({ length: PH4_MASK_COUNT }, () => {
			const maskUniforms = createHorizonsMaskUniforms();
			maskUniforms.uMaskEdgeOpacity.value = WIREFRAME_OPACITY;
			maskUniforms.uMaskFeather.value = PORTAL_FEATHER_CELLS;
			const material = new THREE.ShaderMaterial({
				vertexShader: VERT,
				fragmentShader: FRAG,
				uniforms: {
					uMaskStartCenter: maskUniforms.uMaskStartCenter,
					uMaskCenter: maskUniforms.uMaskCenter,
					uMaskStartHalfSize: maskUniforms.uMaskStartHalfSize,
					uMaskHalfSize: maskUniforms.uMaskHalfSize,
					uMaskPixelSize: maskUniforms.uMaskPixelSize,
					uMaskFeather: maskUniforms.uMaskFeather,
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
			for (const layer of this.layers) layer.target = 0;
			return;
		}
		const masks = this.masksFor(bounds, media?.video ?? null);
		// Only the first tile waits, even if the pointer switches tiles mid-reveal.
		if (this.layers.some((layer) => layer.target === 1 && layer.key !== tileKey)) {
			this.captionReady = true;
		}
		const current = this.layers.find((layer) => layer.key === tileKey);
		for (const layer of this.layers) layer.target = 0;
		if (current) {
			Object.assign(current, masks);
			current.target = 1;
			return;
		}
		// Reuse a free mask slot, or evict the oldest portal if all are still morphing.
		const used = new Set(this.layers.map(({ slot }) => slot));
		let slot = this.slots.findIndex((_, i) => !used.has(i));
		if (slot < 0) slot = this.layers.shift()!.slot;
		this.layers.push({ key: tileKey, media: media ?? null, slot, open: 0, openVelocity: 0, target: 1, ...masks });
	}

	/** Wait for the first preview to open, then switch captions immediately until the pointer leaves. */
	openWindow(): PortalWindow | null {
		if (!this.captionReady) return null;
		const layer = this.layers.find(({ target }) => target === 1);
		if (!layer?.media || layer.gate === 0) return null;
		const { x, y, hx, hy } = layer.end;
		return { x, y, hx, hy, title: layer.media.title, blurb: layer.media.blurb };
	}

	/** The tile whose portal is open or opening. */
	get openKey(): object | undefined {
		return this.layers.find(({ target }) => target === 1)?.key;
	}

	/** Whether a client point is on the hovered tile's opened portal, which reaches well past the tile. */
	covers(x: number, y: number): boolean {
		const layer = this.layers.find(({ target }) => target === 1);
		if (!layer || layer.open < PORTAL_HOLD_OPEN) return false;
		const { end } = layer;
		return Math.abs(x - end.x) < end.hx && Math.abs(y - end.y) < end.hy;
	}

	/** The mask for a tile: it starts on the tile and grows, as the PJs do, into a window centred on it, here shaped like its video and just covering the tile's box. */
	private masksFor(bounds: TileBounds, video: HTMLVideoElement | null) {
		const margin = WINDOW_MARGIN_PX * bounds.pxScale;
		// The smallest window in the video's own proportions that covers the tile's box, so the footage is never cropped.
		const aspect = video?.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 1;
		const hy = Math.max(bounds.halfHeight + margin, (bounds.halfWidth + margin) / aspect);
		const hx = hy * aspect;
		// Cells scale with the ribbon like the PJ masks', and the start shape sits 1.5 cells inside the tile.
		const cell = Math.max(2, Math.round(PORTAL_PIXEL_PX * bounds.pxScale));
		const inset = cell * 1.5;
		const start: Mask = { x: bounds.x, y: bounds.y, hx: Math.max(2, bounds.halfWidth - inset), hy: Math.max(2, bounds.halfHeight - inset), cell };
		const end: Mask = { x: bounds.x, y: bounds.y, hx, hy, cell };
		return { start, end, gate: portalFacingGate(bounds.facing) };
	}

	private textureFor(video: HTMLVideoElement) {
		let texture = this.textures.get(video);
		if (!texture) {
			texture = new THREE.VideoTexture(video);
			// Show the loaded frame at once, before playback presents its first one.
			if (video.readyState >= 2) texture.needsUpdate = true;
			this.textures.set(video, texture);
		}
		return texture;
	}

	/**
	 * Advances the reveals and updates the masks; true while any portal is on screen or animating. `boundsOf` finds
	 * where a tile is now, so every portal, including ones still closing, stays attached to its tile as the ribbon
	 * scrolls.
	 */
	update(dt: number, reducedMotion: boolean, boundsOf?: (key: object) => TileBounds | null): boolean {
		for (const layer of this.layers) {
			const bounds = layer.key && boundsOf?.(layer.key);
			if (bounds) Object.assign(layer, this.masksFor(bounds, layer.media?.video ?? null));
		}
		for (const layer of this.layers) stepPortalSpring(layer, layer.target === 1, dt, reducedMotion);
		this.layers = this.layers.filter(({ open, target }) => open > 0 || target === 1);

		const active = this.layers.find(({ target }) => target === 1);
		// Footage plays only while a portal shows it, and picks up where it left off.
		const showing = new Set(this.layers.map(({ media }) => media?.video));
		for (const video of this.playing) {
			if (showing.has(video)) continue;
			video.pause();
			this.playing.delete(video);
		}
		for (const video of showing) {
			if (!video || this.playing.has(video)) continue;
			this.playing.add(video);
			void video.play().catch(() => { /* The portal holds a still frame until playback is allowed. */ });
		}
		this.captionReady = !!active && (this.captionReady || active.open >= OPEN_ENOUGH);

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
			maskUniforms.uMaskReveal.value = revealForMorph(layer.open) * layer.gate;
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
