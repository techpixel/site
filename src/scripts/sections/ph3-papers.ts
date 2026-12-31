import * as THREE from 'three';
import { hideUnderPortals, type ProjectMaskUniforms } from '../horizons-mask';
import { PH3_CARDS_WIDTH_PX, PH3_PAPERS_WIDTH_PX, PH3_SECTION_PX } from './ph3-cards';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
	type OutwardSurfaceSample,
} from '../ribbon-content';

const PAPER_WIDTH = 147.755;
const PAPER_HEIGHT = 190.126;
const TEXTURE_SCALE = 4;
export const EMAIL = ['me', 'manitej.com'].join('@');
// Placeholder until the real resume is published.
const RESUME_URL = '/resume.pdf';
const FONT = 'Allo, sans-serif';
const PAPER_COLOR = '#f7f7f6';

const GRID_LONG = 12;
const TAPE_LENGTH = 26.378;
const TAPE_WIDTH = 9.544;
const TAPE_GRID = 8;
const FLAP_REST_ANGLE = 0.35;
const FLAP_MIN_ANGLE = 0.08;
const FLAP_MAX_ANGLE = 1.25;
// Scroll speed (rad/s of helix rotation) to extra flap lift, and the spring that follows it.
const FLAP_SCROLL_GAIN = 0.55;
const FLAP_SPRING = 16;
const FLAP_DAMPING = 0.32;

// Contact paper: the lower strip is perforated into seven tear-off email tabs.
const TAB_COUNT = 7;
const TAB_TOP = 128;
const TAB_HEIGHT = PAPER_HEIGHT - TAB_TOP;
const TAB_WIDTH = PAPER_WIDTH / TAB_COUNT;
const TAB_GAP = 0.5;
const TAB_ROWS = 8;
const TAB_COLS = 1;
const TAB_REST_ANGLE = 0.07;
const TAB_MIN_ANGLE = 0.015;
const TAB_MAX_ANGLE = 0.9;
const TAB_SCROLL_GAIN = 0.3;
const TAB_SPRING = 11;
const TAB_DAMPING = 0.22;
// Torn tab: how hard it is pulled down (world units/s²), and how far below the ribbon it falls before it is dropped.
const TEAR_GRAVITY = 3.4;
const TEAR_FALL_LIMIT = 40;

interface TapeSpec {
	x: number;
	y: number;
	angle: number;
}

interface FlapSpec {
	// Leg length (px) of the folded-up triangle at the paper's top-left corner.
	size: number;
}

interface PaperSpec {
	id: 'work' | 'resume' | 'contact';
	// Center and tilt on the unrolled PH3 face in Figma 18:837.
	x: number;
	y: number;
	angle: number;
	border: boolean;
	// Distance the paper sits off the wall (world units); papers taped over others stack higher.
	base: number;
	// A creased corner that lifts off the wall and flaps.
	flap?: FlapSpec;
	// Which edges are torn so they look roughed up.
	rough?: 'bottom-right' | 'left';
	tapes: TapeSpec[];
	// Paper-local y where the mesh ends (tear-off tabs hang below).
	bottom: number;
}

const PAPERS: PaperSpec[] = [
	{
		id: 'work',
		x: 1425,
		y: 76.48,
		angle: THREE.MathUtils.degToRad(3),
		border: true,
		base: 0.028,
		flap: { size: PAPER_WIDTH / 4 },
		rough: 'left',
		tapes: [
			{ x: 4.33, y: 183.2, angle: 49.33 },
			{ x: 141.4, y: 6.35, angle: 49.33 },
		],
		bottom: PAPER_HEIGHT,
	},
	{
		id: 'contact',
		x: 1571.88,
		y: 126.59,
		angle: THREE.MathUtils.degToRad(-4.08),
		border: true,
		base: 0.02,
		tapes: [
			{ x: 142.9, y: 6.26, angle: 52.68 },
			{ x: 3.41, y: 6.8, angle: 133.18 },
		],
		bottom: TAB_TOP,
	},
	{
		id: 'resume',
		x: 1696,
		y: 90.47,
		angle: THREE.MathUtils.degToRad(0.84),
		border: true,
		base: 0.012,
		rough: 'bottom-right',
		tapes: [
			{ x: 141.9, y: 4.6, angle: 47.75 },
			{ x: 141.9, y: 185.5, angle: 132.25 },
		],
		bottom: PAPER_HEIGHT,
	},
];

const smooth = (t: number) => t * t * (3 - 2 * t);

function paperZ(spec: PaperSpec): number {
	return spec.base;
}

// Paper-local px (origin top-left) to PH3 face px.
function toFace(spec: PaperSpec, x: number, y: number) {
	const lx = x - PAPER_WIDTH / 2;
	const ly = y - PAPER_HEIGHT / 2;
	const cos = Math.cos(spec.angle);
	const sin = Math.sin(spec.angle);
	return { x: spec.x + lx * cos - ly * sin, y: spec.y + lx * sin + ly * cos };
}

function loadImage(file: string): Promise<HTMLImageElement | null> {
	const image = new Image();
	image.src = `/images/ph3/${file}`;
	return image.decode().then(() => image, () => null);
}

function makeTexture(canvas: HTMLCanvasElement, anisotropy: number) {
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = anisotropy;
	return texture;
}

function createCanvas(width: number, height: number) {
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(width * TEXTURE_SCALE);
	canvas.height = Math.round(height * TEXTURE_SCALE);
	const ctx = canvas.getContext('2d')!;
	ctx.scale(TEXTURE_SCALE, TEXTURE_SCALE);
	return { canvas, ctx };
}

interface PaperImages {
	contactPhoto: HTMLImageElement | null;
	resumePhoto: HTMLImageElement | null;
	verticalCut: HTMLImageElement | null;
	horizontalCut: HTMLImageElement | null;
}

// Deterministic pseudo-random in [0, 1) so the torn edge is the same on every load.
const noise = (n: number) => Math.abs((Math.sin(n * 12.9898) * 43758.5453) % 1);

// Tears the bottom and right edges into a jagged line (deepest at the bottom-right corner) and outlines it in black.
function roughenBottomRight(ctx: CanvasRenderingContext2D, inverted = 0) {
	const step = 3;
	const corner = 8;
	const rightStart = PAPER_HEIGHT * 0.45;
	const bottomStart = PAPER_WIDTH * 0.3;
	const depth = (t: number, seed: number) => 0.8 + noise(seed) * (1.5 + 5 * t * t);

	// Torn edge, running from the straight right edge to the straight bottom edge.
	const edge: [number, number][] = [[PAPER_WIDTH, rightStart]];
	for (let y = rightStart; y <= PAPER_HEIGHT - corner; y += step) {
		const t = (y - rightStart) / (PAPER_HEIGHT - rightStart);
		edge.push([PAPER_WIDTH - depth(t, y + 99), y]);
	}
	edge.push([PAPER_WIDTH - corner * 0.8, PAPER_HEIGHT - corner * 0.3]);
	for (let x = PAPER_WIDTH - corner; x >= bottomStart; x -= step) {
		const t = (x - bottomStart) / (PAPER_WIDTH - bottomStart);
		edge.push([x, PAPER_HEIGHT - depth(t, x)]);
	}
	edge.push([bottomStart, PAPER_HEIGHT]);

	ctx.save();
	// Keep only the paper inside the torn outline.
	ctx.globalCompositeOperation = 'destination-in';
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.lineTo(PAPER_WIDTH, 0);
	for (const [x, y] of edge) ctx.lineTo(x, y);
	ctx.lineTo(0, PAPER_HEIGHT);
	ctx.closePath();
	ctx.fill();

	ctx.globalCompositeOperation = 'source-over';
	ctx.lineWidth = 1.2;
	ctx.lineJoin = 'round';
	const strokeEdge = (color: string) => {
		ctx.strokeStyle = color;
		ctx.beginPath();
		edge.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
		ctx.stroke();
	};
	strokeEdge('#000');
	if (inverted > 0) {
		// As the paper inverts to black, the torn edge fades to a white outline.
		ctx.save();
		ctx.globalAlpha = inverted;
		strokeEdge('#fff');
		ctx.restore();
	}
	ctx.restore();
}

// Tears the middle of the left edge into a jagged line, deepest halfway down, and outlines it in black.
function roughenLeft(ctx: CanvasRenderingContext2D) {
	const step = 3;
	const top = PAPER_HEIGHT * 0.3;
	const bottom = PAPER_HEIGHT * 0.88;
	const edge: [number, number][] = [[0, top]];
	for (let y = top; y <= bottom; y += step) {
		const t = (y - top) / (bottom - top);
		const bump = Math.sin(t * Math.PI);
		edge.push([0.8 + noise(y + 31) * (1.2 + 5 * bump), y]);
	}
	edge.push([0, bottom]);

	ctx.save();
	ctx.globalCompositeOperation = 'destination-in';
	ctx.beginPath();
	ctx.moveTo(0, 0);
	ctx.lineTo(PAPER_WIDTH, 0);
	ctx.lineTo(PAPER_WIDTH, PAPER_HEIGHT);
	ctx.lineTo(0, PAPER_HEIGHT);
	for (let i = edge.length - 1; i >= 0; i--) ctx.lineTo(edge[i][0], edge[i][1]);
	ctx.closePath();
	ctx.fill();

	ctx.globalCompositeOperation = 'source-over';
	ctx.strokeStyle = '#000';
	ctx.lineWidth = 1.2;
	ctx.lineJoin = 'round';
	ctx.beginPath();
	edge.forEach(([x, y], index) => (index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
	ctx.stroke();
	ctx.restore();
}

const NO_TABS: ReadonlySet<number> = new Set();

function paintPaper(
	spec: PaperSpec,
	ctx: CanvasRenderingContext2D,
	images: PaperImages,
	depleted = false,
	inverted = false,
	tornTabs: ReadonlySet<number> = NO_TABS,
) {
	const ink = inverted ? '#fff' : '#000';
	ctx.fillStyle = inverted ? '#000' : PAPER_COLOR;
	ctx.fillRect(0, 0, PAPER_WIDTH, PAPER_HEIGHT);
	if (spec.border) {
		ctx.strokeStyle = ink;
		ctx.lineWidth = 1;
		ctx.strokeRect(0.5, 0.5, PAPER_WIDTH - 1, PAPER_HEIGHT - 1);
	}
	ctx.fillStyle = ink;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'top';

	if (spec.id === 'resume') {
		ctx.font = `500 24px ${FONT}`;
		ctx.fillText('Resume ↗', PAPER_WIDTH / 2, 19);
		if (images.resumePhoto) ctx.drawImage(images.resumePhoto, 7, 63, 130.5, 87);
	} else if (spec.id === 'work') {
		ctx.font = `500 25.5px ${FONT}`;
		ctx.fillText('I’m looking', PAPER_WIDTH / 2, 70);
		ctx.fillText('for work', PAPER_WIDTH / 2, 101);
	} else {
		if (images.contactPhoto) ctx.drawImage(images.contactPhoto, 35, 14, 70, 70);
		if (depleted) {
			ctx.font = `500 17px ${FONT}`;
			ctx.fillText('I don’t have', PAPER_WIDTH / 2, 89);
			ctx.fillText('anymore', PAPER_WIDTH / 2, 108);
		} else {
			ctx.font = `500 20px ${FONT}`;
			ctx.fillText('Contact Me', PAPER_WIDTH / 2, 94);
		}
		// Where a tab has been torn off, the paper's bottom edge gets an outline.
		for (const index of tornTabs) ctx.fillRect(index * TAB_WIDTH, TAB_TOP - 1.5, TAB_WIDTH, 1.5);
		// Grey dashed perforation across the top of the tabs.
		ctx.fillStyle = '#8c8c8c';
		for (let x = 1; x < PAPER_WIDTH - 1; x += 4) ctx.fillRect(x, TAB_TOP, 2.4, 1.4);
		ctx.fillStyle = '#000';
		for (let tab = 0; tab < TAB_COUNT; tab++) {
			const x = tab * TAB_WIDTH;
			// Each tab is outlined on its sides and bottom; the top is the dotted perforation.
			ctx.fillRect(x + TAB_GAP / 2, TAB_TOP, 1, TAB_HEIGHT);
			ctx.fillRect(x + TAB_WIDTH - TAB_GAP / 2 - 1, TAB_TOP, 1, TAB_HEIGHT);
			ctx.fillRect(x, PAPER_HEIGHT - 1, TAB_WIDTH, 1);
			ctx.save();
			ctx.translate(x + TAB_WIDTH / 2, 157);
			ctx.rotate(Math.PI / 2);
			ctx.font = `500 6px ${FONT}`;
			ctx.textBaseline = 'middle';
			ctx.fillText(EMAIL, 0, 0);
			ctx.restore();
		}
	}
}

function paintTape(ctx: CanvasRenderingContext2D) {
	ctx.fillStyle = 'rgba(217, 217, 217, 0.55)';
	ctx.fillRect(0, 0, TAPE_LENGTH, TAPE_WIDTH);
	ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
	ctx.lineWidth = 1;
	ctx.strokeRect(0.5, 0.5, TAPE_LENGTH - 1, TAPE_WIDTH - 1);
}

// Grid stops along one axis; `first` pins the second stop so a corner cell has exact leg lengths.
function axisStops(length: number, count: number, first?: number): number[] {
	if (first === undefined) return Array.from({ length: count + 1 }, (_, i) => (length * i) / count);
	return [0, ...Array.from({ length: count + 1 }, (_, i) => first + ((length - first) * i) / count)];
}

interface Flap {
	position: THREE.BufferAttribute;
	color: THREE.BufferAttribute;
	// The flap triangle has its own vertices so it can take one flat tone.
	tipIndex: number;
	hingeA: THREE.Vector3;
	hingeB: THREE.Vector3;
	axis: THREE.Vector3;
	tip: THREE.Vector3;
	out: THREE.Vector3;
	// +1 when positive rotation about the crease lifts the tip off the wall.
	sign: number;
}

interface TornState {
	position: THREE.Vector3;
	velocity: THREE.Vector3;
	rotX: number;
	rotZ: number;
	spinX: number;
	spinZ: number;
}

interface Tab {
	pivot: THREE.Group;
	mesh: THREE.Mesh;
	material: THREE.MeshBasicMaterial;
	index: number;
	// +1 when rotating about the hinge swings the free end away from the wall.
	swing: number;
	angle: number;
	velocity: number;
	torn: TornState | null;
}

export class Ph3PapersOverlay {
	readonly group = new THREE.Group();
	private readonly papers = new Map<PaperSpec['id'], THREE.Mesh>();
	private readonly tabs: Tab[] = [];
	private flap: Flap | null = null;
	private flapYOffset = 0;
	private resumeHovered = false;
	private resumeProgress = 0;
	private repaintResume: ((progress: number) => void) | null = null;
	// Repaints the contact paper for the set of tabs torn off so far.
	private repaintContact: ((torn: ReadonlySet<number>) => void) | null = null;
	private flapAngle = FLAP_REST_ANGLE;
	private flapVelocity = 0;
	private scrollSpeed = 0;
	private lastTabUpdate: number | null = null;
	// Called after the email is copied by tearing off a tab.
	onCopy: (() => void) | null = null;
	private lastUpdate: number | null = null;
	private readonly tabByMesh = new Map<THREE.Object3D, Tab>();
	private readonly textures: THREE.Texture[] = [];
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly sampler: OutwardSurfaceSampler;
	private readonly worldPerPx: number;
	private readonly halfA: number;
	private readonly halfB: number;
	private readonly forwardIsRight: boolean;
	private readonly samplerStartPx = PH3_SECTION_PX.left + PH3_CARDS_WIDTH_PX;
	private readonly reducedMotion: boolean;
	private disposed = false;

	constructor(
		renderer: THREE.WebGLRenderer,
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		private readonly projectMasks: ProjectMaskUniforms,
		onUpdate: () => void,
	) {
		this.sampler = sampler;
		this.worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		this.halfA = radialThickness * 0.5;
		this.halfB = faceHeight * 0.5;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.forwardIsRight = sampler.sampleAtOutwardArc(
			this.samplerStartPx * this.worldPerPx,
		).forwardIsRight;
		this.group.visible = false;
		void this.build(Math.min(16, renderer.capabilities.getMaxAnisotropy()), onUpdate);
	}

	private sampleFacePx(x: number): OutwardSurfaceSample {
		const strip = x - PH3_CARDS_WIDTH_PX;
		const arcPx =
			this.samplerStartPx +
			(this.forwardIsRight ? strip : PH3_PAPERS_WIDTH_PX - strip);
		return this.sampler.sampleAtOutwardArc(arcPx * this.worldPerPx);
	}

	private point(x: number, y: number, depth: number, out = new THREE.Vector3()) {
		const sample = this.sampleFacePx(x);
		return out
			.copy(sample.center)
			.addScaledVector(sample.U, this.halfA + depth)
			.addScaledVector(sample.upDir, this.halfB - y * this.worldPerPx);
	}

	private buildPaperGeometry(spec: PaperSpec) {
		const first = spec.flap?.size;
		const xs = axisStops(PAPER_WIDTH, GRID_LONG, first);
		const ys = axisStops(spec.bottom, GRID_LONG, first);
		const cols = xs.length;
		const rows = ys.length;
		const frame = this.sampleFacePx(toFace(spec, PAPER_WIDTH / 2, PAPER_HEIGHT / 2).x);

		const grid: THREE.Vector3[] = [];
		const positions: number[] = [];
		const uvs: number[] = [];
		const addVertex = (point: THREE.Vector3, x: number, y: number) => {
			positions.push(point.x, point.y, point.z);
			uvs.push(x / PAPER_WIDTH, 1 - y / PAPER_HEIGHT);
		};
		for (const y of ys) {
			for (const x of xs) {
				const face = toFace(spec, x, y);
				const p = this.point(face.x, face.y, paperZ(spec));
				grid.push(p);
				addVertex(p, x, y);
			}
		}

		const index: number[] = [];
		for (let j = 0; j < rows - 1; j++) {
			for (let i = 0; i < cols - 1; i++) {
				const a = j * cols + i;
				const b = a + 1;
				const c = a + cols;
				const d = c + 1;
				// The flap corner is the lone triangle (a, c, b) of the first cell.
				if (spec.flap && i === 0 && j === 0) index.push(b, c, d);
				else index.push(a, c, b, b, c, d);
			}
		}

		let flap: Flap | null = null;
		const tipIndex = grid.length;
		if (spec.flap) {
			addVertex(grid[0], xs[0], ys[0]);
			addVertex(grid[1], xs[1], ys[0]);
			addVertex(grid[cols], xs[0], ys[1]);
			index.push(tipIndex, tipIndex + 2, tipIndex + 1);
		}

		const geometry = new THREE.BufferGeometry();
		const position = new THREE.Float32BufferAttribute(positions, 3);
		const color = new THREE.Float32BufferAttribute(new Array(positions.length).fill(1), 3);
		geometry.setAttribute('position', position);
		geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
		geometry.setAttribute('color', color);
		geometry.setIndex(index);
		geometry.computeBoundingSphere();

		if (spec.flap) {
			const hingeA = grid[1].clone();
			const hingeB = grid[cols].clone();
			flap = {
				position,
				color,
				tipIndex,
				hingeA,
				hingeB,
				axis: hingeB.clone().sub(hingeA).normalize(),
				tip: grid[0].clone(),
				out: frame.U.clone(),
				sign: 1,
			};
			const probe = this.flapTip(flap, 0.3, new THREE.Vector3());
			flap.sign = probe.sub(flap.tip).dot(flap.out) >= 0 ? 1 : -1;
			this.flap = flap;
		}
		return geometry;
	}

	private flapTip(flap: Flap, angle: number, out: THREE.Vector3) {
		return out
			.copy(flap.tip)
			.sub(flap.hingeA)
			.applyAxisAngle(flap.axis, angle * flap.sign)
			.add(flap.hingeA);
	}

	private stepFlap(dt: number) {
		if (this.reducedMotion) return;
		const target =
			FLAP_REST_ANGLE + THREE.MathUtils.clamp(this.scrollSpeed * FLAP_SCROLL_GAIN, -0.3, 0.9);
		const accel =
			-FLAP_SPRING * FLAP_SPRING * (this.flapAngle - target) -
			2 * FLAP_DAMPING * FLAP_SPRING * this.flapVelocity;
		this.flapVelocity += accel * dt;
		this.flapAngle += this.flapVelocity * dt;
		if (this.flapAngle < FLAP_MIN_ANGLE || this.flapAngle > FLAP_MAX_ANGLE) {
			this.flapAngle = THREE.MathUtils.clamp(this.flapAngle, FLAP_MIN_ANGLE, FLAP_MAX_ANGLE);
			this.flapVelocity *= -0.3;
		}
	}

	private poseFlap() {
		const flap = this.flap;
		if (!flap) return;
		const angle = this.flapAngle;
		const tip = this.flapTip(flap, angle, new THREE.Vector3());
		flap.position.setXYZ(flap.tipIndex, tip.x, tip.y + this.flapYOffset, tip.z);
		flap.position.needsUpdate = true;

		// One flat tone for the whole folded facet; it darkens as the fold opens.
		const tone = 0.93 - 0.12 * smooth(Math.min(1, angle / 0.9));
		for (let k = 0; k < 3; k++) flap.color.setXYZ(flap.tipIndex + k, tone, tone, tone);
		flap.color.needsUpdate = true;
	}

	/** Keeps the animated folded corner aligned when the coil stretches vertically. */
	setFlapYOffset(dy: number) {
		this.flapYOffset = dy;
		this.poseFlap();
	}

	getFlapTipPosition(): THREE.Vector3 | null {
		return this.flap ? this.flap.tip : null;
	}

	private stepResumeHover(dt: number) {
		const target = this.resumeHovered ? 1 : 0;
		if (this.resumeProgress === target) return;
		const step = this.reducedMotion ? 1 : dt / 0.14;
		this.resumeProgress = THREE.MathUtils.clamp(
			this.resumeProgress + Math.sign(target - this.resumeProgress) * step,
			0,
			1,
		);
		this.repaintResume?.(smooth(this.resumeProgress));
	}

	// Helix rotation speed (rad/s); scrolling forward lifts the corner and scrolling back presses it down.
	setScrollSpeed(speed: number) {
		this.scrollSpeed = speed;
	}

	private buildTapeGeometry(
		spec: PaperSpec,
		tape: TapeSpec,
		depthAt: (x: number, y: number) => number,
	) {
		const cos = Math.cos(THREE.MathUtils.degToRad(tape.angle));
		const sin = Math.sin(THREE.MathUtils.degToRad(tape.angle));
		const positions: number[] = [];
		const uvs: number[] = [];
		const index: number[] = [];
		for (let j = 0; j <= 1; j++) {
			for (let i = 0; i <= TAPE_GRID; i++) {
				const lx = (i / TAPE_GRID - 0.5) * TAPE_LENGTH;
				const ly = (j - 0.5) * TAPE_WIDTH;
				const x = tape.x + lx * cos - ly * sin;
				const y = tape.y + lx * sin + ly * cos;
				const face = toFace(spec, x, y);
				const p = this.point(face.x, face.y, depthAt(x, y));
				positions.push(p.x, p.y, p.z);
				uvs.push(i / TAPE_GRID, 1 - j);
			}
		}
		for (let i = 0; i < TAPE_GRID; i++) {
			const a = i;
			const b = i + 1;
			const c = i + TAPE_GRID + 1;
			const d = c + 1;
			index.push(a, c, b, b, c, d);
		}
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
		geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
		geometry.setIndex(index);
		geometry.computeBoundingSphere();
		return geometry;
	}

	// One email tab hanging from the perforation, pivoting about its top edge.
	private buildTab(spec: PaperSpec, index: number, texture: THREE.Texture) {
		const x0 = index * TAB_WIDTH + TAB_GAP / 2;
		const w = TAB_WIDTH - TAB_GAP;
		const cx = x0 + w / 2;
		const hinge = (x: number, y: number) => {
			const face = toFace(spec, x, y);
			return this.point(face.x, face.y, paperZ(spec));
		};
		const origin = hinge(cx, TAB_TOP);
		const right = hinge(cx + 1, TAB_TOP).sub(hinge(cx - 1, TAB_TOP)).normalize();
		const down = hinge(cx, TAB_TOP + 1).sub(hinge(cx, TAB_TOP - 1)).normalize();
		const up = down.clone().negate();
		up.addScaledVector(right, -up.dot(right)).normalize();
		const out = new THREE.Vector3().crossVectors(right, up).normalize();

		const frame = this.sampleFacePx(toFace(spec, cx, TAB_TOP).x);
		const swing = out.dot(frame.U) >= 0 ? 1 : -1;

		const anchor = new THREE.Group();
		anchor.matrix.makeBasis(right, up, out).setPosition(origin);
		anchor.matrix.decompose(anchor.position, anchor.quaternion, anchor.scale);
		const pivot = new THREE.Group();
		anchor.add(pivot);

		const wpp = this.worldPerPx;
		const positions: number[] = [];
		const uvs: number[] = [];
		const indices: number[] = [];
		for (let j = 0; j <= TAB_ROWS; j++) {
			const t = j / TAB_ROWS;
			for (let i = 0; i <= TAB_COLS; i++) {
				const lx = (i / TAB_COLS - 0.5) * w;
				const y = t * TAB_HEIGHT;
				// Torn paper hangs with a slight outward bow.
				positions.push(lx * wpp, -y * wpp, 0.012 * (y / TAB_HEIGHT) ** 2);
				uvs.push((x0 + (i / TAB_COLS) * w) / PAPER_WIDTH, 1 - (TAB_TOP + y) / PAPER_HEIGHT);
			}
		}
		for (let j = 0; j < TAB_ROWS; j++) {
			for (let i = 0; i < TAB_COLS; i++) {
				const a = j * (TAB_COLS + 1) + i;
				const b = a + 1;
				const c = a + TAB_COLS + 1;
				indices.push(a, c, b, b, c, c + 1);
			}
		}
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
		geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
		geometry.setIndex(indices);
		geometry.computeBoundingSphere();

		const material = new THREE.MeshBasicMaterial({
			map: texture,
			side: THREE.DoubleSide,
			toneMapped: false,
		});
		const mesh = new THREE.Mesh(geometry, material);
		mesh.renderOrder = 1.15;
		pivot.add(mesh);
		this.group.add(anchor);

		const tab: Tab = {
			pivot,
			mesh,
			material,
			index,
			swing,
			angle: TAB_REST_ANGLE,
			velocity: 0,
			torn: null,
		};
		this.tabs.push(tab);
		this.tabByMesh.set(mesh, tab);
	}

	private poseTab(tab: Tab, seconds: number) {
		const i = tab.index;
		const twist = this.reducedMotion
			? 0
			: 0.025 * Math.sin(seconds * 1.3 + i * 1.1) +
				THREE.MathUtils.clamp(this.scrollSpeed * 0.03, -0.1, 0.1) * Math.sin(i * 2.1 + 0.5);
		tab.pivot.rotation.x = -tab.angle * tab.swing;
		tab.pivot.rotation.z = twist;
	}

	private stepTabs(seconds: number, dt: number) {
		for (const tab of this.tabs) {
			if (tab.torn) {
				this.stepTorn(tab, dt);
				continue;
			}
			if (!this.reducedMotion) {
				const i = tab.index;
				const lift = THREE.MathUtils.clamp(this.scrollSpeed * TAB_SCROLL_GAIN, -0.2, 0.75);
				const target =
					TAB_REST_ANGLE +
					0.035 * Math.sin(seconds * 1.7 + i * 0.7) +
					0.02 * Math.sin(seconds * 3.1 + i * 1.9 + 1) +
					lift * (1 + 0.3 * Math.sin(i * 1.7));
				const accel =
					-TAB_SPRING * TAB_SPRING * (tab.angle - target) -
					2 * TAB_DAMPING * TAB_SPRING * tab.velocity;
				tab.velocity += accel * dt;
				tab.angle += tab.velocity * dt;
				if (tab.angle < TAB_MIN_ANGLE || tab.angle > TAB_MAX_ANGLE) {
					tab.angle = THREE.MathUtils.clamp(tab.angle, TAB_MIN_ANGLE, TAB_MAX_ANGLE);
					tab.velocity *= -0.3;
				}
			}
			this.poseTab(tab, seconds);
		}
	}

	private stepTorn(tab: Tab, dt: number) {
		const torn = tab.torn!;
		if (this.reducedMotion || torn.position.y < -TEAR_FALL_LIMIT) {
			tab.mesh.visible = false;
			return;
		}
		torn.velocity.y -= TEAR_GRAVITY * dt;
		torn.position.addScaledVector(torn.velocity, dt);
		torn.spinX *= 1 - 1.2 * dt;
		torn.spinZ *= 1 - 0.6 * dt;
		torn.rotX += torn.spinX * dt;
		torn.rotZ += torn.spinZ * dt;
		tab.pivot.position.copy(torn.position);
		tab.pivot.rotation.x = torn.rotX;
		tab.pivot.rotation.z = torn.rotZ;
	}

	private tear(tab: Tab) {
		// The tab is pulled straight down off its perforation, tilting out only a little.
		const sign = tab.index % 2 === 0 ? 1 : -1;
		tab.torn = {
			position: new THREE.Vector3(),
			velocity: new THREE.Vector3(0, -0.9, 0.12 * tab.swing),
			rotX: tab.pivot.rotation.x,
			rotZ: tab.pivot.rotation.z,
			spinX: -0.8 * tab.swing,
			spinZ: 0.4 * sign,
		};
		this.repaintContact?.(new Set(this.tabs.filter((t) => t.torn).map((t) => t.index)));
	}

	private copyEmail() {
		const done = () => this.onCopy?.();
		const fallback = () => {
			const field = document.createElement('textarea');
			field.value = EMAIL;
			field.setAttribute('readonly', '');
			field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
			document.body.appendChild(field);
			field.select();
			try {
				if (document.execCommand('copy')) done();
			} finally {
				field.remove();
			}
		};
		if (navigator.clipboard?.writeText) navigator.clipboard.writeText(EMAIL).then(done, fallback);
		else fallback();
	}

	private async build(anisotropy: number, onUpdate: () => void) {
		const [contactPhoto, resumePhoto, verticalCut, horizontalCut] = await Promise.all([
			loadImage('contact.webp'),
			loadImage('resume.webp'),
			loadImage('perforation-vertical.svg'),
			loadImage('perforation-horizontal.svg'),
			document.fonts.load('500 24px Allo').catch(() => []),
		]);
		if (this.disposed) return;
		const images: PaperImages = { contactPhoto, resumePhoto, verticalCut, horizontalCut };

		const tape = createCanvas(TAPE_LENGTH, TAPE_WIDTH);
		paintTape(tape.ctx);
		const tapeTexture = makeTexture(tape.canvas, anisotropy);
		const tapeMaterial = new THREE.MeshBasicMaterial({
			map: tapeTexture,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			toneMapped: false,
		});
		hideUnderPortals(tapeMaterial, this.projectMasks);
		this.textures.push(tapeTexture);

		PAPERS.forEach((spec, order) => {
			const { canvas, ctx } = createCanvas(PAPER_WIDTH, PAPER_HEIGHT);
			paintPaper(spec, ctx, images);
			if (spec.id === 'contact') {
				this.repaintContact = (torn) => {
					paintPaper(spec, ctx, images, torn.size === TAB_COUNT, false, torn);
					texture.needsUpdate = true;
				};
			}
			if (spec.id === 'resume') {
				this.repaintResume = (progress) => {
					ctx.clearRect(0, 0, PAPER_WIDTH, PAPER_HEIGHT);
					paintPaper(spec, ctx, images);
					if (progress > 0) {
						ctx.save();
						ctx.globalAlpha = progress;
						paintPaper(spec, ctx, images, false, true);
						ctx.restore();
					}
					roughenBottomRight(ctx, progress);
					texture.needsUpdate = true;
				};
			}
			if (spec.rough === 'bottom-right') roughenBottomRight(ctx);
			else if (spec.rough === 'left') roughenLeft(ctx);
			const texture = makeTexture(canvas, anisotropy);
			this.textures.push(texture);

			const paper = new THREE.Mesh(
				this.buildPaperGeometry(spec),
				new THREE.MeshBasicMaterial({
					map: texture,
					vertexColors: true,
					side: THREE.DoubleSide,
					toneMapped: false,
					alphaTest: spec.rough ? 0.5 : 0,
				}),
			);
			paper.renderOrder = 1 + order * 0.1;
			this.papers.set(spec.id, paper);
			this.group.add(paper);

			if (spec.id === 'contact') {
				for (let tab = 0; tab < TAB_COUNT; tab++) this.buildTab(spec, tab, texture);
			}

			for (const t of spec.tapes) {
				const depthAt = (x: number, y: number) => {
					const dx = Math.max(0, Math.abs(x - PAPER_WIDTH / 2) - PAPER_WIDTH / 2);
					const dy = Math.max(0, Math.abs(y - PAPER_HEIGHT / 2) - PAPER_HEIGHT / 2);
					const outside = smooth(Math.min(1, Math.hypot(dx, dy) / 7));
					return THREE.MathUtils.lerp(paperZ(spec), spec.base - 0.008, outside) + 0.003;
				};
				const tapeMesh = new THREE.Mesh(this.buildTapeGeometry(spec, t, depthAt), tapeMaterial);
				tapeMesh.renderOrder = 3 + order * 0.1;
				this.group.add(tapeMesh);
			}
		});

		for (const tab of this.tabs) this.poseTab(tab, 0);
		this.poseFlap();
		this.group.visible = true;
		onUpdate();
	}

	update(now: number, visible: boolean): boolean {
		if (!this.needsAnimation(visible)) return false;
		const dt = this.lastUpdate === null ? 1 / 60 : Math.min((now - this.lastUpdate) / 1000, 0.05);
		this.lastUpdate = now;
		this.stepResumeHover(dt);
		this.stepTabs(now / 1000, dt);
		this.stepFlap(dt);
		this.poseFlap();
		return true;
	}

	needsAnimation(visible: boolean): boolean {
		if (!visible) this.lastUpdate = null;
		return !this.disposed && !this.reducedMotion && visible && (this.tabs.length > 0 || this.flap !== null);
	}

	private pick(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): { tab: Tab | null; paper: PaperSpec['id'] | null } | null {
		if (!this.group.visible) return null;
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return null;
		this.ndc.set(
			((clientX - rect.left) / rect.width) * 2 - 1,
			1 - ((clientY - rect.top) / rect.height) * 2,
		);
		this.raycaster.setFromCamera(this.ndc, camera);
		const liveTabs = this.tabs.filter((tab) => !tab.torn).map((tab) => tab.mesh);
		const [hit] = this.raycaster.intersectObjects([...this.papers.values(), ...liveTabs], false);
		if (!hit) return null;
		const tab = this.tabByMesh.get(hit.object) ?? null;
		let paper: PaperSpec['id'] | null = null;
		for (const [id, mesh] of this.papers) if (mesh === hit.object) paper = id;
		if (!tab && !paper) return null;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		if (occluder && occluder.distance < hit.distance - 1e-4) return null;
		return { tab, paper };
	}

	// True over the clickable parts: the contact paper, its tabs and the resume.
	hitTest(...args: Parameters<Ph3PapersOverlay['pick']>): boolean {
		const hit = this.pick(...args);
		return hit !== null && (hit.tab !== null || hit.paper === 'contact' || hit.paper === 'resume');
	}

	// Tracks which paper is hovered (the resume inverts to black) and returns the pointer label for tabs.
	hover(...args: Parameters<Ph3PapersOverlay['pick']>): string | null {
		const hit = this.pick(...args);
		this.resumeHovered = hit?.paper === 'resume';
		return hit?.tab ? 'Copy email' : null;
	}

	clearHover() {
		this.resumeHovered = false;
	}

	handleClick(...args: Parameters<Ph3PapersOverlay['pick']>): boolean {
		const hit = this.pick(...args);
		if (!hit) return false;
		if (hit.tab) {
			this.tear(hit.tab);
			this.copyEmail();
			return true;
		}
		if (hit.paper === 'contact') {
			window.location.href = `mailto:${EMAIL}`;
			return true;
		}
		window.open(RESUME_URL, '_blank', 'noopener,noreferrer');
		return true;
	}

	dispose() {
		this.disposed = true;
		this.group.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			object.geometry.dispose();
			object.material.dispose();
		});
		for (const texture of this.textures) texture.dispose();
	}
}
