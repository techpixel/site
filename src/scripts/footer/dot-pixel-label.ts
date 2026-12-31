import * as THREE from 'three';

// Figma 173:3196's "this is manitej dot com", beneath the coil. The canvas is opaque, so instead of an HTML element
// it's drawn into the coil's own scene: the text set in a 2D canvas, shown on a flat quad in screen space, drawn first
// and without depth so everything on the coil draws over it.
//
// It's lit like the section headers' marquees (work-header.ts): Luminator 8X16 sampled one LED per font dot, drawn as
// round dots on the headers' LED grid at their dot size, so it reads at the same density as ABOUT and PROJECTS.

const VERTEX = /* glsl */ `
uniform vec4 rect;
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4(mix(rect.xy, rect.zw, position.xy * 0.5 + 0.5), 0.0, 1.0);
}
`;

// Black on the page's white: the ink's coverage, faded by `opacity`, as an opaque colour, so it needs no blending.
const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float opacity;
varying vec2 vUv;
void main() {
	float ink = texture2D(map, vUv).a * opacity;
	gl_FragColor = vec4(vec3(1.0 - ink), 1.0);
}
`;

// White ink, blended over whatever is behind it (the black page after the hand's snap).
const FRAGMENT_WHITE = /* glsl */ `
uniform sampler2D map;
uniform float opacity;
varying vec2 vUv;
void main() {
	gl_FragColor = vec4(1.0, 1.0, 1.0, texture2D(map, vUv).a * opacity);
}
`;

export interface PostSpiralLabelStyle {
	text: string;
	/** The LED grid's pitch, in frame px, and each dot's radius as a fraction of the pitch. */
	pitchX: number;
	pitchY: number;
	dotRadius: number;
	/** The most a character moves left and up (LED columns and rows), so the canvas has room for it. */
	reachCols: number;
	reachRows: number;
	/** 'black' (the default): black on an opaque white quad, drawn under everything. 'white': white dots blended over
	 * what's behind; place it with the mesh's renderOrder. */
	ink?: 'black' | 'white';
	/** Dots drawn ahead of the text, as [column, row] on its grid (negative is left of and above the line), posed
	 * first, before its characters. */
	lead?: [number, number][];
}

/** Where one character is: moved `x` LED columns right and `y` rows down from its place, at `alpha`. */
export interface LabelCharPose {
	x: number;
	y: number;
	alpha: number;
}

// Luminator 8X16 sets 16 dots to the em, each in a 125-unit cell of its 2000-unit em, with no descent. Drawn at 48px a
// cell is 3px, so sampling the middle of each 3px cell reads its dots one for one.
const FONT_FAMILY = "'Luminator 8X16', monospace";
const SAMPLE_PX = 3;
const EM_CELLS = 16;
const SAMPLE_FONT = `400 ${SAMPLE_PX * EM_CELLS}px ${FONT_FAMILY}`;

/** The text's lit dots, as [column, row] from the line's top left, grouped by character, and how many columns its
 * advance spans. */
function sampleLuminator(text: string) {
	const chars = Array.from(text);
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) return { cols: 0, chars: chars.map(() => [] as [number, number][]), spans: chars.map(() => [0, 0] as [number, number]) };
	ctx.font = SAMPLE_FONT;
	const cols = Math.round(ctx.measureText(text).width / SAMPLE_PX);
	// Each character's first column: the advance of the text before it.
	const starts = chars.map((_, i) => Math.round(ctx.measureText(chars.slice(0, i).join('')).width / SAMPLE_PX));
	canvas.width = Math.max(1, cols * SAMPLE_PX);
	canvas.height = EM_CELLS * SAMPLE_PX;
	ctx.font = SAMPLE_FONT;
	ctx.fillStyle = '#000';
	ctx.textBaseline = 'alphabetic';
	ctx.fillText(text, 0, EM_CELLS * SAMPLE_PX);
	const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
	const byChar = chars.map(() => [] as [number, number][]);
	for (let row = 0; row < EM_CELLS; row++) {
		for (let col = 0; col < cols; col++) {
			const x = Math.floor((col + 0.5) * SAMPLE_PX);
			const y = Math.floor((row + 0.5) * SAMPLE_PX);
			if (img[(y * canvas.width + x) * 4 + 3] <= 128) continue;
			let i = starts.length - 1;
			while (i > 0 && starts[i] > col) i--;
			byChar[i].push([col, row]);
		}
	}
	// Each character's columns, from its first to the next character's first.
	const spans = starts.map((start, i): [number, number] => [start, i + 1 < starts.length ? starts[i + 1] : cols]);
	return { cols, chars: byChar, spans };
}

export class PostSpiralLabel {
	readonly mesh: THREE.Mesh;
	private readonly canvas = document.createElement('canvas');
	private readonly texture = new THREE.CanvasTexture(this.canvas);
	private readonly material: THREE.ShaderMaterial;
	private layout: { left: number; top: number; scale: number; viewWidth: number; viewHeight: number; pixelRatio: number } | null = null;
	private glyphs: ReturnType<typeof sampleLuminator> | null = null;
	private opacity = 0;
	/** Each character's pose; null while they all sit in place. */
	private poses: LabelCharPose[] | null = null;

	/** How many things are posed: the lead dots (if any), then each character of the text. */
	readonly groupCount: number;

	constructor(
		private readonly style: PostSpiralLabelStyle,
		private readonly onChange: () => void,
	) {
		this.groupCount = Array.from(style.text).length + (style.lead ? 1 : 0);
		this.texture.colorSpace = THREE.NoColorSpace;
		this.texture.generateMipmaps = false;
		this.texture.minFilter = THREE.LinearFilter;
		this.material = new THREE.ShaderMaterial({
			uniforms: {
				map: { value: this.texture },
				opacity: { value: 0 },
				rect: { value: new THREE.Vector4(-1, -1, 1, 1) },
			},
			vertexShader: VERTEX,
			fragmentShader: style.ink === 'white' ? FRAGMENT_WHITE : FRAGMENT,
			transparent: style.ink === 'white',
			depthTest: false,
			depthWrite: false,
		});
		this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
		this.mesh.frustumCulled = false;
		// First of everything, so the coil draws over it.
		this.mesh.renderOrder = -1000;
		this.mesh.visible = false;
		document.fonts
			.load(SAMPLE_FONT, style.text)
			.catch(() => undefined)
			.then(() => {
				this.glyphs = sampleLuminator(style.text);
				this.draw();
				this.setOpacity(this.opacity);
				this.onChange();
			});
	}

	/** Puts the line's top left at (`left`, `top`) CSS px, with the frame at `scale`, on a `viewWidth` x `viewHeight` viewport. */
	place(left: number, top: number, scale: number, viewWidth: number, viewHeight: number, pixelRatio: number) {
		this.layout = { left, top, scale, viewWidth, viewHeight, pixelRatio };
		this.draw();
	}

	/** How many LED columns the line spans at rest (0 until the font has loaded). */
	get columns() {
		return this.glyphs?.cols ?? 0;
	}

	/** LED rows in the line. */
	static readonly rows = EM_CELLS;

	/** 0 hidden, 1 fully in: the whole line, on top of each character's own alpha. */
	setOpacity(opacity: number) {
		this.opacity = opacity;
		this.material.uniforms.opacity.value = opacity;
		this.mesh.visible = this.glyphs !== null && this.layout !== null && opacity > 0;
	}

	/**
	 * The posed group (see `groupCount`) of the lit character at viewport point (`x`, `y`) CSS px, or null: blank space
	 * and the lead dots don't count. Hit-tests each character's column span over the line's full height, at rest.
	 */
	charAt(x: number, y: number): number | null {
		const { layout, glyphs } = this;
		if (!layout || !glyphs) return null;
		const pitchX = this.style.pitchX * layout.scale;
		const pitchY = this.style.pitchY * layout.scale;
		const col = (x - layout.left) / pitchX;
		const row = (y - layout.top) / pitchY;
		if (row < 0 || row >= EM_CELLS) return null;
		const i = glyphs.spans.findIndex(([start, end]) => col >= start && col < end);
		if (i < 0 || glyphs.chars[i].length === 0) return null;
		return i + (this.style.lead ? 1 : 0);
	}

	/** Poses the lead dots and each character (`groupCount` poses), or puts them all back in place (null). Moves are smooth,
	 * not whole LEDs, so a character glides between grid places every frame instead of hopping. */
	setCharPoses(poses: LabelCharPose[] | null) {
		this.poses = poses;
		this.draw();
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.texture.dispose();
	}

	private draw() {
		const { layout, glyphs } = this;
		if (!layout || !glyphs) return;
		const ctx = this.canvas.getContext('2d');
		if (!ctx) return;
		const groups = this.style.lead ? [this.style.lead, ...glyphs.chars] : glyphs.chars;
		// Room to the left and above for things on their way in, and for lead dots that sit left of and above the line.
		const lead = this.style.lead ?? [];
		const reachCols = this.style.reachCols + Math.max(0, ...lead.map(([col]) => -col));
		const reachRows = this.style.reachRows + Math.max(0, ...lead.map(([, row]) => -row));
		const pitchX = this.style.pitchX * layout.scale;
		const pitchY = this.style.pitchY * layout.scale;
		const radius = this.style.dotRadius * Math.min(pitchX, pitchY);
		const width = (glyphs.cols + reachCols) * pitchX;
		const height = (EM_CELLS + reachRows) * pitchY;
		const ratio = layout.pixelRatio;
		const canvasWidth = Math.max(1, Math.round(width * ratio));
		const canvasHeight = Math.max(1, Math.round(height * ratio));
		if (canvasWidth !== this.canvas.width || canvasHeight !== this.canvas.height) {
			// A new size needs fresh GPU storage: dropping the old lets the next render allocate it.
			this.texture.dispose();
			this.canvas.width = canvasWidth;
			this.canvas.height = canvasHeight;
		}
		ctx.setTransform(canvasWidth / width, 0, 0, canvasHeight / height, 0, 0);
		ctx.clearRect(0, 0, width, height);
		groups.forEach((dots, i) => {
			const pose = this.poses?.[i] ?? { x: 0, y: 0, alpha: 1 };
			if (pose.alpha <= 0 || dots.length === 0) return;
			const dx = reachCols + pose.x;
			const dy = reachRows + pose.y;
			ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, pose.alpha)})`;
			ctx.beginPath();
			for (const [col, row] of dots) {
				const x = (col + dx + 0.5) * pitchX;
				const y = (row + dy + 0.5) * pitchY;
				ctx.moveTo(x + radius, y);
				ctx.arc(x, y, radius, 0, Math.PI * 2);
			}
			ctx.fill();
		});
		this.texture.needsUpdate = true;
		setScreenRect(this.material, layout.left - reachCols * pitchX, layout.top - reachRows * pitchY, width, height, layout.viewWidth, layout.viewHeight);
	}
}

/** Puts a screen quad's `rect` uniform on a box given in CSS px of a `viewWidth` x `viewHeight` viewport. */
function setScreenRect(material: THREE.ShaderMaterial, left: number, top: number, width: number, height: number, viewWidth: number, viewHeight: number) {
	const toNdcX = (x: number) => (x / viewWidth) * 2 - 1;
	const toNdcY = (y: number) => 1 - (y / viewHeight) * 2;
	material.uniforms.rect.value.set(toNdcX(left), toNdcY(top + height), toNdcX(left + width), toNdcY(top));
}
