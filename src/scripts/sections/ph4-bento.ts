import * as THREE from 'three';
import { SHOW_ALL_PROJECTS } from '../../lib/flags';
import { PROJECT_MOSAIC_MASKS_GLSL, stepPortalSpring, type PortalSpring, type ProjectMaskUniforms } from '../horizons-mask';
import type { PortalMedia } from './ph4-portal';
import { PROJECTS_END_PX } from './pj4-warp';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';

// Figma PH4 58:8151 / backside 86:9837: five 242px columns, 8px apart.
export const COLUMN_GAP = 8;
/** Black gap between PH4 and the project card before it. */
export const PH4_LEADING_GAP = 8;
const COLUMN_W = 242;
const COLUMN_PITCH = COLUMN_W + COLUMN_GAP;
const COLUMN_COUNT = 5;
export const PH4_FULL_WIDTH_PX = 2 * PH4_LEADING_GAP + COLUMN_COUNT * COLUMN_W + (COLUMN_COUNT - 1) * COLUMN_GAP;
/** HIDE-ALL-PROJECTS: takes no room on the ribbon while hidden. To revert, width: PH4_FULL_WIDTH_PX. */
export const PH4_SECTION_PX = {
	left: PROJECTS_END_PX,
	width: SHOW_ALL_PROJECTS ? PH4_FULL_WIDTH_PX : 0,
} as const;

const TEXTURE_SCALE = 2;
const CARD_RADIUS = 8;
const PLACEHOLDER_BLURB = 'This is a short blurb explaining what this project is.';
/**
 * Placeholder projects; every tile shows one of these. The tile on the ribbon is the still `thumbnail`, and only its hover
 * portal plays `video`. `focusY` is how far down the thumbnail the tile's crop is centred, 0-1. `headerColor` is the colour
 * the spiral's wireframe takes where the portal covers it: white over dark footage, black over bright.
 */
const PLACEHOLDER_PROJECTS = [
	{ thumbnail: '/images/ph4/tablet.webp', focusY: 0.41, video: '/videos/bento-placeholder.webm', headerColor: 0x000000 },
	{ thumbnail: '/images/ph4/hello.webp', focusY: 0.5, video: '/videos/bento-placeholder-2.webm', headerColor: 0xffffff },
] as const;
/** Shows until a thumbnail loads. */
const TILE_FILL = '#1c1c1c';

type Rect = readonly [x: number, y: number, w: number, h: number];

// One column at a time, left to right and looping, slides its tile up and out while the next slides up from below,
// cut off by the clip bound.
const COLUMN_TOP = 8;
const COLUMN_H = 182;
const slotX = (slot: number) => PH4_LEADING_GAP + slot * COLUMN_PITCH;
/** A column's box, where its tile rests between swaps. */
const slotRect = (slot: number): Rect => [slotX(slot), COLUMN_TOP, COLUMN_W, COLUMN_H];
/** One project's tile. Its identity is the key the portal follows. */
interface Tile {
	/** Index into PLACEHOLDER_PROJECTS. */
	project: number;
}
interface Column {
	tile: Tile;
	/** The tile sliding out while `tile` slides in, and when that swap started. */
	leaving: Tile | null;
	startMs: number;
	/** Set once a swap is hovered: it springs to whichever tile was pointed at, `leaving` (0) or `tile` (1), instead of running on. */
	settle: (PortalSpring & { to: 0 | 1 }) | null;
	/** When the pointer was last on the column. */
	hoveredMs: number;
}
// A column's swap starts every STEP_MS and takes SLIDE_MS.
const STEP_MS = 3200;
const SLIDE_MS = 1400;
/** A column waits this long after the pointer leaves before it swaps, so its portal has closed first. */
const AFTER_HOVER_MS = 1000;
/** One column height plus a gap, so the incoming tile sits a gap below the outgoing one. */
const SLIDE_PX = COLUMN_H + COLUMN_GAP;
const easeInOut = (t: number) => t * t * (3 - 2 * t);
const wrap = (n: number) => ((n % COLUMN_COUNT) + COLUMN_COUNT) % COLUMN_COUNT;

export class Ph4Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	/** Every project's thumbnail, cropped to a tile, side by side. The shader slides and rounds them, so it is only drawn as they load. */
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly sampler: OutwardSurfaceSampler;
	private readonly radialThickness: number;
	private readonly faceHeight: number;
	private readonly thumbnails = PLACEHOLDER_PROJECTS.map(({ thumbnail }) => {
		const image = new Image();
		image.onload = () => {
			if (this.disposed) return;
			this.paintThumbnails();
			this.requestRender();
		};
		image.src = thumbnail;
		return image;
	});
	/** Loaded up front so a portal opens without a wait; the portal plays them only while it is open. */
	private readonly videos = PLACEHOLDER_PROJECTS.map(({ video: src }) => {
		const video = document.createElement('video');
		video.src = src;
		video.muted = true;
		video.loop = true;
		video.playsInline = true;
		video.preload = 'auto';
		return video;
	});
	/** What the hover portal plays and says for the tile under the pointer after the last `hitTest` that returned 'tile'. */
	hoveredMedia: PortalMedia = this.mediaFor(0);
	/** Identifies that tile, so a move to another tile can be told apart. */
	hoveredTileKey: object = this.videos;
	/** Section-space rect [x, y, w, h] of that tile. */
	private hoveredRect: Rect = [0, 0, 0, 0];
	private timeMs = 0;
	/** Alternating projects, so side-by-side columns differ. */
	private readonly columns: Column[] = Array.from({ length: COLUMN_COUNT }, (_, i) => ({
		tile: { project: i % PLACEHOLDER_PROJECTS.length }, leaving: null, startMs: 0, settle: null, hoveredMs: -Infinity,
	}));
	private readonly columnUniforms = Array.from({ length: COLUMN_COUNT }, () => new THREE.Vector4());
	/** Swaps started so far; the next one is for column `swaps % 5`. */
	private swaps = 1;
	/** When the next column swap is due. */
	private nextSwapMs = STEP_MS;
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
		this.canvas.width = PLACEHOLDER_PROJECTS.length * COLUMN_W * TEXTURE_SCALE;
		this.canvas.height = COLUMN_H * TEXTURE_SCALE;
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
				uniform vec4 uColumns[${COLUMN_COUNT}]; // its tile's project and top (px), then the leaving tile's (project -1 for none)
				varying vec2 vUv;
				const vec2 TILE = vec2(${COLUMN_W.toFixed(1)}, ${COLUMN_H.toFixed(1)});
				const float RADIUS = ${CARD_RADIUS.toFixed(1)};
				const float SCALE = ${TEXTURE_SCALE.toFixed(1)};

				// Draws a project's tile over the colour so far; p is in px from the tile's top left.
				vec3 tileOver(vec3 under, vec2 p, float project) {
					if (project < 0.0) return under;
					vec2 corner = abs(p - TILE * 0.5) - (TILE * 0.5 - RADIUS);
					float outside = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - RADIUS;
					vec2 inside = clamp(p, vec2(0.5 / SCALE), TILE - 0.5 / SCALE);
					vec3 image = texture2D(uMap, vec2((project * TILE.x + inside.x) / (TILE.x * ${PLACEHOLDER_PROJECTS.length.toFixed(1)}), 1.0 - inside.y / TILE.y)).rgb;
					return mix(under, image, clamp(0.5 - outside * SCALE, 0.0, 1.0));
				}
				${PROJECT_MOSAIC_MASKS_GLSL}
				void main() {
					if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
					vec2 p = vec2(vUv.x * ${PH4_SECTION_PX.width.toFixed(1)} - ${PH4_LEADING_GAP.toFixed(1)}, (1.0 - vUv.y) * ${RIBBON_HEIGHT_PX.toFixed(1)});
					vec3 color = vec3(0.0);
					// Figma "clip bound" 70:9445: tiles sliding in or out are cut off at the edge of the content area.
					if (p.y > ${COLUMN_TOP.toFixed(1)} && p.y < ${(COLUMN_TOP + COLUMN_H).toFixed(1)}) {
						int slot = clamp(int(floor(p.x / ${COLUMN_PITCH.toFixed(1)})), 0, ${COLUMN_COUNT - 1});
						p.x -= float(slot) * ${COLUMN_PITCH.toFixed(1)};
						vec4 column = uColumns[slot];
						color = tileOver(color, vec2(p.x, p.y - column.y), column.x);
						color = tileOver(color, vec2(p.x, p.y - column.w), column.z);
					}
					gl_FragColor = vec4(color, 1.0);
				}
			`,
			uniforms: { uMap: { value: this.texture }, uColumns: { value: this.columnUniforms }, ...maskUniforms },
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.paintThumbnails();
		this.placeTiles();
	}

	private mediaFor(project: number): PortalMedia {
		return { video: this.videos[project], headerColor: PLACEHOLDER_PROJECTS[project].headerColor, title: `Example Project ${project + 1} ↗`, blurb: PLACEHOLDER_BLURB };
	}

	/** How far a column's swap has moved, 0-1; 1 when it is at rest. */
	private slideProgress({ leaving, startMs, settle }: Column) {
		if (!leaving) return 1;
		return settle ? settle.open : easeInOut(THREE.MathUtils.clamp((this.timeMs - startMs) / SLIDE_MS, 0, 1));
	}

	/** Holds a column under the pointer. If it is mid-swap, it settles on `tile` from where it is, at the speed it has. */
	private holdColumn(slot: number, tile: Tile) {
		const column = this.columns[slot];
		if (column.leaving && !column.settle) {
			const t = THREE.MathUtils.clamp((this.timeMs - column.startMs) / SLIDE_MS, 0, 1);
			column.settle = { open: easeInOut(t), openVelocity: 6 * t * (1 - t) * 1000 / SLIDE_MS, to: tile === column.leaving ? 0 : 1 };
		}
		this.hoveredSlot = slot;
		this.hoveredTileKey = tile;
		this.hoveredMedia = this.mediaFor(tile.project);
		this.hoveredRect = slotRect(slot);
	}

	/** The column showing a tile, or -1 once the tile has left. */
	private slotOf(key: object) {
		return this.columns.findIndex(({ tile, leaving }) => tile === key || leaving === key);
	}

	private paintThumbnails() {
		const { ctx } = this;
		const [w, h] = [COLUMN_W, COLUMN_H];
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = TILE_FILL;
		ctx.fillRect(0, 0, PLACEHOLDER_PROJECTS.length * w, h);
		this.thumbnails.forEach((image, i) => {
			if (!image.naturalWidth) return;
			const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
			const sw = w / scale;
			const sh = h / scale;
			const focusY = PLACEHOLDER_PROJECTS[i].focusY * image.naturalHeight;
			const sy = THREE.MathUtils.clamp(focusY - sh / 2, 0, image.naturalHeight - sh);
			ctx.drawImage(image, (image.naturalWidth - sw) / 2, sy, sw, sh, i * w, 0, w, h);
		});
		this.texture.needsUpdate = true;
	}

	/** Puts each column's tile, and the one sliding out ahead of it, where they are now. The column moves as one sheet, so every gap stays constant. */
	private placeTiles() {
		this.columns.forEach((column, slot) => {
			const progress = this.slideProgress(column);
			this.columnUniforms[slot].set(
				column.tile.project,
				COLUMN_TOP + (1 - progress) * SLIDE_PX,
				column.leaving?.project ?? -1,
				COLUMN_TOP - progress * SLIDE_PX,
			);
		});
	}

	/** Advances the column swaps; true while one moves. */
	update(dt: number): boolean {
		this.timeMs += dt * 1000;
		if (this.hoveredSlot !== null) this.columns[this.hoveredSlot].hoveredMs = this.timeMs;
		if (this.timeMs >= this.nextSwapMs) {
			const column = this.columns[wrap(this.swaps - 1)];
			// A column that is or was just hovered keeps its tile; its swap waits.
			if (!column.leaving && this.timeMs - column.hoveredMs >= AFTER_HOVER_MS) {
				column.leaving = column.tile;
				column.tile = { project: (column.tile.project + 1) % PLACEHOLDER_PROJECTS.length };
				column.startMs = this.timeMs;
				this.swaps++;
				this.nextSwapMs = this.timeMs + STEP_MS;
			}
		}
		let moved = false;
		for (const column of this.columns) {
			if (!column.leaving) continue;
			moved = true;
			const { settle } = column;
			if (settle) stepPortalSpring(settle, settle.to === 1, dt, false);
			if (settle ? settle.open !== settle.to : this.timeMs - column.startMs < SLIDE_MS) continue;
			// Settling back on the outgoing tile calls the swap off.
			if (settle?.to === 0) column.tile = column.leaving;
			column.leaving = null;
			column.settle = null;
		}
		if (moved) this.placeTiles();
		return moved;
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
		const point = this.pick(clientX, clientY, canvas, camera, occluders);
		if (!point || point.y < COLUMN_TOP || point.y > COLUMN_TOP + COLUMN_H) return null;
		// Split each interior gap between its neighbours so even a slow crossing keeps the hover active.
		const slot = THREE.MathUtils.clamp(Math.floor((point.x - PH4_LEADING_GAP + COLUMN_GAP / 2) / COLUMN_PITCH), 0, COLUMN_COUNT - 1);
		if (point.x < slotX(0) || point.x > slotX(COLUMN_COUNT - 1) + COLUMN_W) return null;
		const { tile, leaving, settle } = this.columns[slot];
		// Mid-swap, take the tile drawn under the pointer. Once the column is settling on one, it stays the answer.
		const seam = COLUMN_TOP + (1 - this.slideProgress(this.columns[slot])) * SLIDE_PX - COLUMN_GAP / 2;
		const pointedAtLeaving = settle ? settle.to === 0 : point.y < seam;
		this.holdColumn(slot, leaving && pointedAtLeaving ? leaving : tile);
		return 'tile';
	}

	/** Screen-space bounds (client px, centre and half size) of the hovered column's box, projected through the curved ribbon. */
	hoveredTileBounds(canvas: HTMLCanvasElement, camera: THREE.Camera) {
		return this.projectRect(this.hoveredRect, canvas, camera);
	}

	/** Screen-space bounds of the box of the column showing the tile `key` (see `hoveredTileKey`), or null once it has left. */
	tileBounds(key: object, canvas: HTMLCanvasElement, camera: THREE.Camera) {
		const slot = this.slotOf(key);
		return slot < 0 ? null : this.projectRect(slotRect(slot), canvas, camera);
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
		const { center, U, upDir } = this.sampler.sampleAtOutwardArc(middle * worldPerPx);
		point.copy(center)
			.addScaledVector(U, this.radialThickness * 0.5 + 0.0015)
			.addScaledVector(upDir, this.faceHeight * 0.5 - (ry + rh / 2) * worldPerPx);
		this.mesh.localToWorld(point);
		const normal = U.clone().transformDirection(this.mesh.matrixWorld);
		const facing = normal.dot(camera.getWorldPosition(new THREE.Vector3()).sub(point).normalize());
		return {
			x: (minX + maxX) / 2,
			y: (minY + maxY) / 2,
			halfWidth: (maxX - minX) / 2,
			halfHeight: (maxY - minY) / 2,
			pxScale,
			facing,
		};
	}

	/** Keeps a tile hovered while the pointer is on its portal; false once the tile has gone. */
	holdTile(key: object): boolean {
		const slot = this.slotOf(key);
		if (slot < 0) return false;
		const { tile, leaving } = this.columns[slot];
		this.holdColumn(slot, leaving === key ? leaving : tile);
		return true;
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
