import * as THREE from 'three';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import type { PortalMedia } from './ph4-portal';
import { PROJECTS_END_PX } from './pj4-warp';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH4 58:8151 / backside 86:9837: five 242px columns, 8px apart.
export const COLUMN_GAP = 8;
/** Black gap between PH4 and the project card before it. */
export const PH4_LEADING_GAP = 8;
const COLUMN_W = 242;
const COLUMN_PITCH = COLUMN_W + COLUMN_GAP;
const COLUMN_COUNT = 5;
export const PH4_SECTION_PX = {
	left: PROJECTS_END_PX,
	width: 2 * PH4_LEADING_GAP + COLUMN_COUNT * COLUMN_W + (COLUMN_COUNT - 1) * COLUMN_GAP,
} as const;

const TEXTURE_SCALE = 2;
const CARD_RADIUS = 8;
/**
 * Placeholder footage; every tile plays one of these. `headerColor` is the colour the spiral's wireframe takes where the
 * hover portal covers it: white over dark footage, black over bright.
 */
const PLACEHOLDER_BLURB = 'This is a short blurb explaining what this project is.';
const PLACEHOLDER_VIDEOS = [
	{ src: '/videos/bento-placeholder.webm', headerColor: 0x000000 },
	{ src: '/videos/bento-placeholder-2.webm', headerColor: 0xffffff },
] as const;
/** Behind the footage, so a dropped frame at a loop seam shows dark rather than white. */
const VIDEO_TILE_FILL = '#1c1c1c';

type Rect = readonly [x: number, y: number, w: number, h: number];

// One column at a time, left to right and looping, slides its tile up and out while the next slides up from below,
// cut off by the clip bound.
const COLUMN_TOP = 8;
const COLUMN_H = 182;
const TILE_RECT: Rect = [0, 0, COLUMN_W, COLUMN_H];
const slotX = (slot: number) => PH4_LEADING_GAP + slot * COLUMN_PITCH;
/** One tile of footage. Its identity is the key the portal follows while the tile slides. */
interface Tile {
	rect: Rect;
	video: number;
}
// A column's swap starts every STEP_MS and takes SLIDE_MS.
const STEP_MS = 3200;
const SLIDE_MS = 1400;
/** One column height plus a gap, so the incoming tile sits a gap below the outgoing one. */
const SLIDE_PX = COLUMN_H + COLUMN_GAP;
const easeInOut = (t: number) => t * t * (3 - 2 * t);
const wrap = (n: number) => ((n % COLUMN_COUNT) + COLUMN_COUNT) % COLUMN_COUNT;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.roundRect(x, y, w, h, radius);
}

export class Ph4Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly sampler: OutwardSurfaceSampler;
	private readonly radialThickness: number;
	private readonly faceHeight: number;
	/** Placeholder footage drawn into the tiles, cover-fitted. */
	private readonly videos = PLACEHOLDER_VIDEOS.map(({ src }) => {
		const video = document.createElement('video');
		video.src = src;
		video.muted = true;
		video.loop = true;
		video.playsInline = true;
		video.preload = 'auto';
		void video.play().catch(() => { /* Tiles stay dark until playback is allowed. */ });
		return video;
	});
	/** The last good frame of each video, so a seek at a loop point holds the picture instead of dropping it. */
	private readonly snapshots = PLACEHOLDER_VIDEOS.map(() => document.createElement('canvas'));
	/** What the hover portal plays and says for the tile under the pointer after the last `hitTest` that returned 'tile'. */
	hoveredMedia: PortalMedia = this.mediaFor(0);
	/** Identifies that tile, so a move to another tile can be told apart. */
	hoveredTileKey: object = this.videos;
	/** Section-space rect [x, y, w, h] of that tile. */
	private hoveredRect: Rect = [0, 0, 0, 0];
	private timeMs = 0;
	/** Alternating footage, so side-by-side columns differ. */
	private readonly tiles: Tile[] = Array.from({ length: COLUMN_COUNT }, (_, i) => ({ rect: TILE_RECT, video: i % PLACEHOLDER_VIDEOS.length }));
	/** The tile sliding out of a column, and when its swap started. */
	private readonly leaving: (Tile | undefined)[] = [];
	private readonly swapStart: number[] = [];
	/** Swaps started so far; the next one is for column `swaps % 5`. */
	private swaps = 1;
	/** When the next column swap is due. */
	private nextSwapMs = STEP_MS;
	/** A sliding column the pointer is over: its tile (at its resting place) is open in the portal, and the slide completes once the mask covers it. */
	private pendingJump: { slot: number; key: Tile } | null = null;
	/** The column under the pointer, which holds still. */
	private hoveredSlot: number | null = null;
	private disposed = false;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly requestRender: () => void,
	) {
		this.sampler = sampler;
		this.radialThickness = radialThickness;
		this.faceHeight = faceHeight;
		const { width } = PH4_SECTION_PX;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, PH4_SECTION_PX.left, width, radialThickness, faceHeight);
		const material = new THREE.ShaderMaterial({
			vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				uniform sampler2D uMap;
				varying vec2 vUv;
				${PROJECT_MOSAIC_MASKS_GLSL}
				void main() {
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
				}
			`,
			uniforms: { uMap: { value: this.texture }, ...maskUniforms },
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.paint();
	}

	private mediaFor(video: number): PortalMedia {
		return { video: this.videos[video], headerColor: PLACEHOLDER_VIDEOS[video].headerColor, title: `Example Project ${video + 1} ↗`, blurb: PLACEHOLDER_BLURB };
	}

	/** Footage for a column's next tile, different from the one it replaces. */
	private nextTile(slot: number): Tile {
		return { rect: TILE_RECT, video: (this.tiles[slot].video + 1) % this.videos.length };
	}

	/** Tiles of a column as drawn now: the incoming one, plus the outgoing one while it is still sliding out. */
	private drawnRects(slot: number) {
		const drawn: { tile: Tile; x: number; y: number }[] = [];
		const elapsed = this.timeMs - (this.swapStart[slot] ?? -Infinity);
		// The column moves as one sheet, so every gap stays constant.
		const progress = easeInOut(THREE.MathUtils.clamp(elapsed / SLIDE_MS, 0, 1));
		const old = this.leaving[slot];
		if (old && progress < 1) drawn.push({ tile: old, x: slotX(slot), y: COLUMN_TOP - progress * SLIDE_PX });
		drawn.push({ tile: this.tiles[slot], x: slotX(slot), y: COLUMN_TOP + (1 - progress) * SLIDE_PX });
		return drawn;
	}

	/** The incoming tile of a column at its resting place, as `drawnRects` would report it once the slide is done. */
	private settledRects(slot: number) {
		return [{ tile: this.tiles[slot], x: slotX(slot), y: COLUMN_TOP }];
	}

	/** The tile waiting for its column's slide to finish under the portal, if any. */
	get pendingJumpKey(): object | null {
		return this.pendingJump?.key ?? null;
	}

	/** Finishes the pending slide in one step, which the fully open portal hides. */
	completeJump() {
		if (!this.pendingJump) return;
		const { slot } = this.pendingJump;
		this.swapStart[slot] = this.timeMs - SLIDE_MS;
		this.hoveredSlot = slot;
		this.pendingJump = null;
	}

	private paint() {
		const { ctx } = this;
		const { width } = PH4_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);

		this.videos.forEach((video, i) => {
			if (video.readyState < 2 || video.seeking || !video.videoWidth) return;
			const snapshot = this.snapshots[i];
			if (snapshot.width !== video.videoWidth || snapshot.height !== video.videoHeight) {
				snapshot.width = video.videoWidth;
				snapshot.height = video.videoHeight;
			}
			snapshot.getContext('2d')?.drawImage(video, 0, 0);
		});
		// Figma "clip bound" 70:9445: tiles sliding in or out are cut off at the edge of the content area.
		ctx.save();
		ctx.beginPath();
		ctx.rect(PH4_LEADING_GAP, COLUMN_TOP, width - 2 * PH4_LEADING_GAP, COLUMN_H);
		ctx.clip();
		for (let slot = 0; slot < COLUMN_COUNT; slot++) {
			for (const { tile, x, y } of this.drawnRects(slot)) {
				const [, , w, h] = tile.rect;
				const frame = this.snapshots[tile.video];
				if (y >= COLUMN_TOP + COLUMN_H || y + h <= COLUMN_TOP) continue;
				ctx.fillStyle = VIDEO_TILE_FILL;
				roundedRect(ctx, x, y, w, h, CARD_RADIUS);
				ctx.fill();
				if (frame.width > 0) {
					const scale = Math.max(w / frame.width, h / frame.height);
					const sw = w / scale;
					const sh = h / scale;
					ctx.save();
					ctx.clip();
					ctx.drawImage(frame, (frame.width - sw) / 2, (frame.height - sh) / 2, sw, sh, x, y, w, h);
					ctx.restore();
				}
			}
		}
		ctx.restore();
		this.texture.needsUpdate = true;
	}

	/** Advances the column swaps and repaints. */
	update(dt: number): boolean {
		this.timeMs += dt * 1000;
		// The hovered column holds still: a slide in progress freezes, and its next swap waits until the pointer leaves.
		const held = this.hoveredSlot;
		if (held !== null && this.swapStart[held] !== undefined && this.timeMs - this.swapStart[held] < SLIDE_MS) {
			this.swapStart[held] += dt * 1000;
		}
		if (this.timeMs >= this.nextSwapMs) {
			const slot = wrap(this.swaps - 1);
			if (slot !== held) {
				this.leaving[slot] = this.tiles[slot];
				this.tiles[slot] = this.nextTile(slot);
				this.swapStart[slot] = this.timeMs;
				this.swaps++;
				this.nextSwapMs = this.timeMs + STEP_MS;
			}
		}
		this.paint();
		return true;
	}

	private pick(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]) {
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
		this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
		this.raycaster.setFromCamera(this.pointer, camera);
		const [hit] = this.raycaster.intersectObject(this.mesh);
		if (!hit?.uv) return null;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return null;
		return hit.uv.set(hit.uv.x * PH4_SECTION_PX.width, (1 - hit.uv.y) * RIBBON_HEIGHT_PX);
	}

	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]): 'tile' | null {
		this.hoveredSlot = null;
		this.pendingJump = null;
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point || point.y < COLUMN_TOP || point.y > COLUMN_TOP + COLUMN_H) return null;
		for (let slot = 0; slot < COLUMN_COUNT; slot++) {
			const sliding = this.isSliding(slot);
			// Over a sliding column, hover the tile that will be there once it settles, and let the portal hide the jump.
			// Split each interior gap between its neighbours so even a slow crossing keeps the hover active.
			const left = slotX(slot) - (slot > 0 ? COLUMN_GAP / 2 : 0);
			const right = slotX(slot) + COLUMN_W + (slot < COLUMN_COUNT - 1 ? COLUMN_GAP / 2 : 0);
			if (point.x < left || point.x > right) continue;
			const tiles = sliding ? this.settledRects(slot) : this.drawnRects(slot);
			for (const { tile, x, y } of tiles) {
				const [, , w, h] = tile.rect;
				if (point.y < y || point.y > y + h) continue;
				if (sliding) this.pendingJump = { slot, key: tile };
				else this.hoveredSlot = slot;
				this.hoveredTileKey = tile;
				this.hoveredMedia = this.mediaFor(tile.video);
				this.hoveredRect = [x, y, w, h];
				return 'tile';
			}
		}
		return null;
	}

	/**
	 * Window depth (what `gl_FragCoord.z` holds) of the spiral's axis beside the last hovered tile. The wireframe past it
	 * belongs to the far half of the coil, which the PH4 portal hides.
	 */
	axisDepth(camera: THREE.Camera) {
		const worldPerPx = this.faceHeight / RIBBON_HEIGHT_PX;
		const [x, , w] = this.hoveredRect;
		const { center } = this.sampler.sampleAtOutwardArc((PH4_SECTION_PX.left + x + w / 2) * worldPerPx);
		this.mesh.updateWorldMatrix(true, false);
		const axis = this.mesh.localToWorld(new THREE.Vector3(0, center.y, 0)).project(camera);
		return axis.z * 0.5 + 0.5;
	}

	/** Screen-space bounds (client px, centre and half size) of the tile `hitTest` last reported, projected through the curved ribbon. */
	hoveredTileBounds(canvas: HTMLCanvasElement, camera: THREE.Camera) {
		return this.projectRect(this.hoveredRect, canvas, camera);
	}

	/** Whether a column is part-way through a swap, so its tiles are moving. */
	private isSliding(slot: number) {
		const start = this.swapStart[slot];
		return start !== undefined && this.timeMs - start < SLIDE_MS && this.leaving[slot] !== undefined;
	}

	/** Whether the tile identified by `key` is in a column that is mid-slide. */
	tileIsSliding(key: object) {
		if (key === this.pendingJump?.key) return false;
		for (let slot = 0; slot < COLUMN_COUNT; slot++) {
			if (this.drawnRects(slot).some(({ tile }) => tile === key)) return this.isSliding(slot);
		}
		return false;
	}

	/** Screen-space bounds of the tile identified by `key` (see `hoveredTileKey`) wherever it is now, or null once it has left. */
	tileBounds(key: object, canvas: HTMLCanvasElement, camera: THREE.Camera) {
		if (this.pendingJump && key === this.pendingJump.key) {
			const found = this.settledRects(this.pendingJump.slot).find(({ tile }) => tile === key);
			if (found) return this.projectRect([found.x, found.y, COLUMN_W, COLUMN_H], canvas, camera);
		}
		for (let slot = 0; slot < COLUMN_COUNT; slot++) {
			const found = this.drawnRects(slot).find(({ tile }) => tile === key);
			if (found) return this.projectRect([found.x, found.y, COLUMN_W, COLUMN_H], canvas, camera);
		}
		return null;
	}

	private ribbonScreenHeight(ribbonX: number, canvas: HTMLCanvasElement, camera: THREE.Camera) {
		const worldPerPx = this.faceHeight / RIBBON_HEIGHT_PX;
		const screen = canvas.getBoundingClientRect();
		const { center, U, upDir } = this.sampler.sampleAtOutwardArc(ribbonX * worldPerPx);
		const project = (y: number) => {
			const point = center.clone()
				.addScaledVector(U, this.radialThickness * 0.5 + 0.0015)
				.addScaledVector(upDir, this.faceHeight * 0.5 - y * worldPerPx);
			this.mesh.localToWorld(point).project(camera);
			return [(point.x * 0.5) * screen.width, (-point.y * 0.5) * screen.height] as const;
		};
		const [topX, topY] = project(0);
		const [bottomX, bottomY] = project(RIBBON_HEIGHT_PX);
		return Math.hypot(topX - bottomX, topY - bottomY);
	}

	private projectRect([rx, ry, rw, rh]: Rect, canvas: HTMLCanvasElement, camera: THREE.Camera) {
		const worldPerPx = this.faceHeight / RIBBON_HEIGHT_PX;
		const screen = canvas.getBoundingClientRect();
		const point = new THREE.Vector3();
		this.mesh.updateWorldMatrix(true, false);
		let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
		const edgeSamples = 6;
		for (let i = 0; i <= edgeSamples; i++) {
			const { center, U, upDir } = this.sampler.sampleAtOutwardArc((PH4_SECTION_PX.left + rx + (rw * i) / edgeSamples) * worldPerPx);
			for (const y of [ry, ry + rh]) {
				point.copy(center)
					.addScaledVector(U, this.radialThickness * 0.5 + 0.0015)
					.addScaledVector(upDir, this.faceHeight * 0.5 - y * worldPerPx);
				this.mesh.localToWorld(point).project(camera);
				const px = screen.left + (point.x * 0.5 + 0.5) * screen.width;
				const py = screen.top + (0.5 - point.y * 0.5) * screen.height;
				minX = Math.min(minX, px);
				maxX = Math.max(maxX, px);
				minY = Math.min(minY, py);
				maxY = Math.max(maxY, py);
			}
		}
		// Screen px per ribbon px, measured down the middle of the ribbon as the PJ portals do, so the mask's cells scale with it.
		const middle = PH4_SECTION_PX.left + rx + rw / 2;
		const pxScale = this.ribbonScreenHeight(middle, canvas, camera) / RIBBON_HEIGHT_PX;
		return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, halfWidth: (maxX - minX) / 2, halfHeight: (maxY - minY) / 2, pxScale };
	}

	/** The pointer left the section. */
	clearHover() {
		this.hoveredSlot = null;
	}

	dispose() {
		this.disposed = true;
		for (const video of this.videos) {
			video.pause();
			video.removeAttribute('src');
			video.load();
		}
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
	}
}
