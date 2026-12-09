import * as THREE from 'three';
import { DVD3_SECTION_PX } from './dvd3-square';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';

// Figma PH6 61:8637: a "RANDOM PHOTOS" label set in bordered mono tiles above a bento of five photo slots.
export const PH6_SECTION_PX = { left: DVD3_SECTION_PX.left + DVD3_SECTION_PX.width, width: 1142 } as const; // 12px after the last photo + DVD4's 4px border = 16px gap

const TEXTURE_SCALE = 2;
// The label flips between two phrases (Figma 62:8934 is the second), one tile at a time, left to right.
export const PH6_LABELS = ['RANDOM PHOTOS  ', 'FROM THE ALBUM '] as const;
export const PH6_LABEL = PH6_LABELS[0];
const HOLD_MS = 3200;
const STEP_MS = 55; // one flap falling
const STAGGER_MS = 55;
// Tiles count up the alphabet (space, A to Z, wrapping) to reach their glyph, so the longest run is a full lap.
const WHEEL = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CYCLE_MS = HOLD_MS + (WHEEL.length - 1) * STEP_MS + STAGGER_MS * PH6_LABELS[0].length;
export const PH6_LABEL_ORIGIN = { x: 8, y: 8 } as const;
export const PH6_TILE = { w: 25.26, h: 42.1, gap: 4, radius: 4.842, border: 1.211, color: '#6b6b6b' } as const;
const LABEL_FONT = '29.053px "Fragment Mono"';
const LABEL_CAP_RATIO = 0.7;
const FACE_SCALE = 4;
const HINGE_DEPTH = 0.006; // world units the flaps' hinge floats above the ribbon face
const TILE_PITCH = PH6_TILE.w + PH6_TILE.gap;
const PHOTO_COLOR = '#ddb6b6'; // placeholder until the photos land
export const PH6_PHOTOS = [
	{ x: 8, y: 58, w: 212, h: 134 },
	{ x: 231, y: 58, w: 212, h: 134 },
	{ x: 454, y: 8, w: 218, h: 184 },
	{ x: 683, y: 8, w: 218, h: 184 },
	{ x: 912, y: 8, w: 218, h: 184 },
] as const;
export const PH6_PHOTO_RADIUS = 8;

export class Ph6Overlay {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	/** The flap cards: real geometry hinged on the ribbon face, swinging out of the spiral. */
	readonly group = new THREE.Group();
	private readonly canvas = document.createElement('canvas');
	private readonly ctx: CanvasRenderingContext2D;
	private readonly texture: THREE.CanvasTexture;
	private disposed = false;
	private readonly startedAt = performance.now();
	private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	private settled = false;
	private readonly faces = new Map<string, THREE.CanvasTexture>();
	private readonly tiles: FlipTile[] = [];
	private readonly geometries: THREE.BufferGeometry[] = [];
	private readonly worldPerPx: number;
	private readonly halfA: number;
	private readonly halfB: number;
	private readonly forwardIsRight: boolean;

	constructor(
		private readonly sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		requestRender: () => void,
	) {
		const { width } = PH6_SECTION_PX;
		this.worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		this.halfA = radialThickness * 0.5;
		this.halfB = faceHeight * 0.5;
		this.forwardIsRight = sampler.sampleAtOutwardArc(PH6_SECTION_PX.left * this.worldPerPx).forwardIsRight;
		this.canvas.width = width * TEXTURE_SCALE;
		this.canvas.height = RIBBON_HEIGHT_PX * TEXTURE_SCALE;
		this.ctx = this.canvas.getContext('2d')!;
		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.minFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = false;

		const geometry = buildRibbonStripGeometry(sampler, PH6_SECTION_PX.left, width, radialThickness, faceHeight);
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

		this.buildTiles();
		this.update(this.startedAt, true);
		void document.fonts.load(LABEL_FONT, 'RANDOM').catch(() => []).then(() => {
			if (this.disposed) return;
			for (const face of this.faces.values()) face.dispose();
			this.faces.clear();
			this.update(performance.now(), true);
			requestRender();
		});
	}

	/** Where a point of the section lands on the ribbon face, `depth` world units off it. */
	private point(xPx: number, yPx: number, depth: number, out = new THREE.Vector3()) {
		const arcPx = PH6_SECTION_PX.left + (this.forwardIsRight ? xPx : PH6_SECTION_PX.width - xPx);
		const sample = this.sampler.sampleAtOutwardArc(arcPx * this.worldPerPx);
		return out
			.copy(sample.center)
			.addScaledVector(sample.U, this.halfA + depth)
			.addScaledVector(sample.upDir, this.halfB - yPx * this.worldPerPx);
	}

	/** A card spanning y0..y1 up from its hinge (world units), its texture running from v0 at y0 to v1 at y1. */
	private card(y0: number, y1: number, v0: number, v1: number, mirror = false) {
		const w = (PH6_TILE.w - 2 * PH6_TILE.border) * this.worldPerPx;
		const geometry = new THREE.PlaneGeometry(w, y1 - y0);
		geometry.translate(0, (y0 + y1) / 2, 0);
		const position = geometry.getAttribute('position');
		const uv = geometry.getAttribute('uv');
		for (let i = 0; i < position.count; i++) {
			uv.setY(i, position.getY(i) > (y0 + y1) / 2 ? v1 : v0);
			if (mirror) uv.setX(i, 1 - uv.getX(i));
		}
		this.geometries.push(geometry);
		return geometry;
	}

	/**
	 * One flap per tile, hinged across the middle of the tile. Its front shows the old top half; its back, the new bottom
	 * half. Turned about the vertical axis and then folded over, the back would end up rotated half a turn, so it is mapped
	 * the other way round: hinge at the middle, free edge at the tile's bottom.
	 */
	private buildTiles() {
		const halfH = ((PH6_TILE.h - 2 * PH6_TILE.border) / 2) * this.worldPerPx;
		const front = this.card(0, halfH, 0.5, 1);
		const back = this.card(0, halfH, 0.5, 0, true);
		const material = () =>
			new THREE.MeshBasicMaterial({ map: this.face(' '), toneMapped: false });
		const mid = PH6_LABEL_ORIGIN.y + PH6_TILE.h / 2;
		for (let i = 0; i < PH6_LABEL.length; i++) {
			const cx = PH6_LABEL_ORIGIN.x + i * TILE_PITCH + PH6_TILE.w / 2;
			const origin = this.point(cx, mid, HINGE_DEPTH);
			const right = this.point(cx + 1, mid, HINGE_DEPTH).sub(this.point(cx - 1, mid, HINGE_DEPTH)).normalize();
			const up = this.point(cx, mid - 1, HINGE_DEPTH).sub(this.point(cx, mid + 1, HINGE_DEPTH)).normalize();
			up.addScaledVector(right, -up.dot(right)).normalize();
			const out = new THREE.Vector3().crossVectors(right, up).normalize();
			const frame = this.sampler.sampleAtOutwardArc(
				(PH6_SECTION_PX.left + (this.forwardIsRight ? cx : PH6_SECTION_PX.width - cx)) * this.worldPerPx,
			);
			const swing = out.dot(frame.U) >= 0 ? 1 : -1;

			const anchor = new THREE.Group();
			anchor.matrix.makeBasis(right, up, out).setPosition(origin);
			anchor.matrix.decompose(anchor.position, anchor.quaternion, anchor.scale);
			const pivot = new THREE.Group();
			const flapFront = new THREE.Mesh(front, material());
			const flapRear = new THREE.Mesh(back, material());
			flapRear.rotation.y = Math.PI;
			pivot.add(flapFront, flapRear);
			pivot.visible = false;
			anchor.add(pivot);
			this.group.add(anchor);
			this.tiles.push({ pivot, flapFront, flapRear, swing });
		}
	}

	private face(glyph: string) {
		let texture = this.faces.get(glyph);
		if (texture) return texture;
		const w = PH6_TILE.w - 2 * PH6_TILE.border;
		const h = PH6_TILE.h - 2 * PH6_TILE.border;
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(w * FACE_SCALE);
		canvas.height = Math.round(h * FACE_SCALE);
		const ctx = canvas.getContext('2d')!;
		ctx.scale(FACE_SCALE, FACE_SCALE);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, w, h);
		if (glyph !== ' ') {
			ctx.font = LABEL_FONT;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			ctx.fillStyle = '#fff';
			ctx.fillText(glyph, w / 2, h / 2 + (29.053 * LABEL_CAP_RATIO) / 2);
		}
		texture = new THREE.CanvasTexture(canvas);
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.minFilter = THREE.LinearFilter;
		texture.generateMipmaps = false;
		this.faces.set(glyph, texture);
		return texture;
	}

	get isAnimating() {
		return !this.reducedMotion;
	}

	/** Advances the flaps and repaints the label while any tile is turning (and once more when the last lands). */
	update(now: number, force = false) {
		if (this.reducedMotion && !force) return false;
		const flipping = this.flipping(now);
		if (!force && !flipping && this.settled) return false;
		this.settled = !flipping;
		this.paint(now);
		return true;
	}

	/** The glyph the tile's flap is leaving and arriving at, and how far through that flip it is, 0 to 1 (null when at rest). */
	private tile(index: number, now: number) {
		const elapsed = now - this.startedAt - HOLD_MS - index * STAGGER_MS;
		if (elapsed < 0 || this.reducedMotion) {
			return { from: PH6_LABELS[0][index], to: PH6_LABELS[0][index], progress: null };
		}
		const cycle = Math.floor(elapsed / CYCLE_MS);
		const local = elapsed - cycle * CYCLE_MS;
		const start = WHEEL.indexOf(PH6_LABELS[cycle % 2][index]);
		const to = PH6_LABELS[(cycle + 1) % 2][index];
		const steps = (WHEEL.indexOf(to) - start + WHEEL.length) % WHEEL.length;
		const step = Math.floor(local / STEP_MS);
		if (step >= steps) return { from: to, to, progress: null };
		return {
			from: WHEEL[(start + step) % WHEEL.length],
			to: WHEEL[(start + step + 1) % WHEEL.length],
			progress: (local - step * STEP_MS) / STEP_MS,
		};
	}

	private flipping(now: number) {
		return [...PH6_LABEL].some((_, i) => this.tile(i, now).progress !== null);
	}

	private paint(now: number) {
		const { ctx } = this;
		const { width } = PH6_SECTION_PX;
		ctx.setTransform(TEXTURE_SCALE, 0, 0, TEXTURE_SCALE, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, width, RIBBON_HEIGHT_PX);

		const border = PH6_TILE.border;
		const innerW = PH6_TILE.w - 2 * border;
		const halfH = (PH6_TILE.h - 2 * border) / 2;
		ctx.lineWidth = border;
		ctx.strokeStyle = PH6_TILE.color;
		[...PH6_LABEL].forEach((_, i) => {
			const { from, to, progress } = this.tile(i, now);
			const left = PH6_LABEL_ORIGIN.x + i * TILE_PITCH;
			const top = PH6_LABEL_ORIGIN.y;
			// What the tile shows under the flap: the new top half and the old bottom half (the same glyph at rest).
			const upper = (this.face(to).image as HTMLCanvasElement);
			const lower = (this.face(progress === null ? to : from).image as HTMLCanvasElement);
			const sh = upper.height / 2;
			ctx.drawImage(upper, 0, 0, upper.width, sh, left + border, top + border, innerW, halfH);
			ctx.drawImage(lower, 0, sh, lower.width, sh, left + border, top + border + halfH, innerW, halfH);
			ctx.beginPath();
			ctx.roundRect(left + border / 2, top + border / 2, PH6_TILE.w - border, PH6_TILE.h - border, PH6_TILE.radius);
			ctx.stroke();

			const tile = this.tiles[i];
			tile.pivot.visible = progress !== null;
			if (progress === null) return;
			// The card falls out of the spiral: its top edge arcs up and over toward the viewer until it lies on the lower half.
			const angle = progress * Math.PI;
			const shade = 1 - 0.5 * Math.sin(angle);
			tile.pivot.rotation.x = angle * tile.swing;
			const front = tile.flapFront.material as THREE.MeshBasicMaterial;
			const rear = tile.flapRear.material as THREE.MeshBasicMaterial;
			front.map = this.face(from);
			rear.map = this.face(to);
			front.color.setScalar(shade);
			rear.color.setScalar(shade);
		});

		ctx.fillStyle = PHOTO_COLOR;
		for (const { x, y, w, h } of PH6_PHOTOS) {
			ctx.beginPath();
			ctx.roundRect(x, y, w, h, PH6_PHOTO_RADIUS);
			ctx.fill();
		}
		this.texture.needsUpdate = true;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.texture.dispose();
		for (const face of this.faces.values()) face.dispose();
		for (const geometry of this.geometries) geometry.dispose();
		for (const { flapFront, flapRear } of this.tiles) {
			(flapFront.material as THREE.Material).dispose();
			(flapRear.material as THREE.Material).dispose();
		}
	}
}

interface FlipTile {
	pivot: THREE.Group;
	flapFront: THREE.Mesh;
	flapRear: THREE.Mesh;
	swing: 1 | -1;
}
