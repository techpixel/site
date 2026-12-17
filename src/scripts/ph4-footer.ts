import * as THREE from 'three';
import { bakeLuminatorLine, LED_DOT_MASK_GLSL, loadLuminatorFont, TRICOLOR_CHEVRON } from './dot-matrix';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { PH4_SECTION_PX } from './ph4-bento';
import { RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';
import { buildHeaderGeometry, HEADER_VERT_SHADER } from './work-header';

// Figma PH4 Footer 86:9818 / backside 86:9822: a 45px black strip hung under all of PH4 whose
// "VIEW ALL PROJECTS ↗" marquee is lit on the same LED shader as the section headers.
export const PH4_FOOTER_PX = {
	left: PH4_SECTION_PX.left,
	width: PH4_SECTION_PX.width,
	height: 45,
	border: 1.5,
	/** The strip overlaps the ribbon's bottom `border` px, so the spiral drops by the rest. */
	extraBottom: 43.5,
} as const;

const LABEL_IDLE = 'VIEW ALL PROJECTS';
const LABEL_VIEWING = 'VIEWING ALL PROJECTS';
// A finer grid than the headers' ~3px pitch: the font's 16 rows at this pitch are Figma's 35.419px text.
const LED_PITCH = 35.419 / 16;
const MARQUEE = {
	pitch: LED_PITCH,
	rows: Math.floor(PH4_FOOTER_PX.height / LED_PITCH),
	scratchCols: 256,
	gapBeforeArrowCols: 5,
	gapAfterArrowCols: 8,
	underlineGapRows: 1,
	pxPerSecond: 56,
	dotRadius: 0.45,
} as const;

/** Figma hover 86:9820: a fill of lit dots slides in from the left behind the black label, and leaves the same way. */
const WIPE_MS = 280;
/** The hover fill's soft edges span this many columns. */
const FADE_COLS = 36;
/** The label's colour cross-fades to the next of the tricolors in a wave from left to right, as the headline accent does. */
const ACCENT_EVERY_MS = 3200;
const ACCENT_WAVE_MS = 1400;
const easeInOut = (t: number) => t * t * (3 - 2 * t);

// The headers' LED shader, plus the hover fill: the label's colour fades between
// the tricolors; under the fill every cell lights in a continuous tricolor gradient that rides along with the text, and the
// label turns black. The fill's edge fades too.
const FOOTER_FRAG_SHADER = /* glsl */ `
uniform sampler2D uCellsMap;
uniform vec2 uHeaderSize;
uniform vec2 uTileSize;
uniform vec2 uDotPitch;
uniform float uDotRadius;
uniform float uBorder;
uniform float uMarqueeOffset;
uniform vec2 uFillRange;
uniform sampler2D uArrowMap;
uniform float uArrowDrop;
uniform vec3 uAccentPrev;
uniform vec3 uAccentNext;
uniform float uAccentProgress;
uniform float uFadeCols;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
varying vec2 vUv;

${LED_DOT_MASK_GLSL}
${PROJECT_MOSAIC_MASKS_GLSL}

void main() {
	vec2 headerPx = vec2(vUv.x, 1.0 - vUv.y) * uHeaderSize;
	vec2 edge = min(headerPx, uHeaderSize - headerPx);
	float edgeDist = min(edge.x, edge.y);
	float borderAa = max(fwidth(edgeDist) * 0.75, 0.35);
	float innerMask = smoothstep(uBorder - borderAa, uBorder + borderAa, edgeDist);
	if (innerMask < 0.01) discard;

	vec2 gridPos = headerPx / uDotPitch;
	vec2 cell = floor(gridPos);
	float totalCols = uHeaderSize.x / uDotPitch.x;
	float fx = (cell.x + 0.5) / totalCols;

	// The fill's soft edges travel from just off the left end to just off the right end.
	float w = uFadeCols / totalCols;
	float fill = smoothstep(uFillRange.x * (1.0 + w) - w, uFillRange.x * (1.0 + w), fx)
		* (1.0 - smoothstep(uFillRange.y * (1.0 + w) - w, uFillRange.y * (1.0 + w), fx));

	float shiftedX = cell.x + uMarqueeOffset;
	cell.x = mod(shiftedX, uTileSize.x);
	vec4 sampleCell = texture2D(uCellsMap, (cell + 0.5) / uTileSize);
	float dotMask = ledDotMask(gridPos, uDotRadius) * innerMask;

	float waveFront = mix(0.0, 1.22, uAccentProgress);
	float accentMix = 1.0 - smoothstep(waveFront - 0.22, waveFront, fx);
	// Inside a PH4 portal the idle strip flips like the Projects header does.
	vec3 base = projectMosaicHeaderColor(gl_FragCoord.xy, mix(uAccentPrev, uAccentNext, accentMix));

	// One smooth pink, slate, peach cycle over three label repeats, riding along with the text.
	float cycle = mod(shiftedX, uTileSize.x * 3.0) / uTileSize.x;
	float slot = floor(cycle);
	vec3 from = slot < 0.5 ? uColor0 : (slot < 1.5 ? uColor1 : uColor2);
	vec3 to = slot < 0.5 ? uColor1 : (slot < 1.5 ? uColor2 : uColor0);
	vec3 gradient = mix(from, to, fract(cycle));

	// The arrows rest uArrowDrop rows low and rise to the capitals on hover.
	vec2 arrowCell = vec2(cell.x, cell.y - uArrowDrop);
	float arrowLit = arrowCell.y >= 0.0 && arrowCell.y < uTileSize.y ? texture2D(uArrowMap, (arrowCell + 0.5) / uTileSize).a : 0.0;

	float isText = step(0.5, max(sampleCell.a, arrowLit));
	float textAlpha = isText;
	float alpha = max(textAlpha, fill) * dotMask;
	if (alpha < 0.01) discard;
	gl_FragColor = vec4(isText > 0.5 ? mix(base, vec3(0.0), fill) : gradient, alpha * projectMosaicEdgeOpacity(gl_FragCoord.xy));
}
`;

// A bold north-east arrow (the font has no ↗ of its own): two-dot strokes, as tall as the capitals.
const ARROW_SIZE = 10;
const ARROW_LOW_ROWS = 4;
const ARROW_RISE_MS = 220;
const isArrowCell = (col: number, row: number) => {
	const head = (row < 2 && col >= 3) || (col >= ARROW_SIZE - 2 && row <= ARROW_SIZE - 4);
	const shaft = row + col === ARROW_SIZE - 1 || row + col === ARROW_SIZE - 2;
	return head || (shaft && row < ARROW_SIZE - 1);
};

export class Ph4FooterOverlay {
	readonly mesh: THREE.Mesh;
	private cellsTexture: THREE.DataTexture;
	private readonly material: THREE.ShaderMaterial;
	private readonly raycaster = new THREE.Raycaster();
	private readonly pointer = new THREE.Vector2();
	private readonly reducedMotion =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	private tileCols = 1;
	private marqueeOffsetCols = 0;
	private accentMs = 0;
	private accentIndex = 0;
	private lastNow = -Infinity;
	private hovered = false;
	/** Edges of the hover fill along the strip, 0 to 1 from the left; nothing shows while they meet. */
	private fillStart = 0;
	private fillEnd = 0;
	/** How far the arrows have risen, 0 (resting low) to 1. */
	private arrowRise = 0;
	private arrowTexture: THREE.DataTexture;
	private idleTile: { cells: THREE.DataTexture; arrows: THREE.DataTexture; tileCols: number } | null = null;
	private viewingTile: { cells: THREE.DataTexture; arrows: THREE.DataTexture; tileCols: number } | null = null;
	private viewing = false;
	private disposed = false;

	constructor(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		maskUniforms: ProjectMaskUniforms,
		private readonly link: HTMLElement,
		private readonly onUpdate: () => void,
	) {
		this.cellsTexture = new THREE.DataTexture(new Uint8Array(MARQUEE.rows * 4), 1, MARQUEE.rows, THREE.RGBAFormat);
		this.cellsTexture.needsUpdate = true;
		this.arrowTexture = this.cellsTexture.clone();
		this.material = new THREE.ShaderMaterial({
			vertexShader: HEADER_VERT_SHADER,
			fragmentShader: FOOTER_FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uCellsMap: { value: this.cellsTexture },
				uHeaderSize: { value: new THREE.Vector2(PH4_FOOTER_PX.width, PH4_FOOTER_PX.height) },
				uTileSize: { value: new THREE.Vector2(1, MARQUEE.rows) },
				uDotPitch: { value: new THREE.Vector2(MARQUEE.pitch, MARQUEE.pitch) },
				uDotRadius: { value: MARQUEE.dotRadius },
				uBorder: { value: PH4_FOOTER_PX.border },
				uMarqueeOffset: { value: 0 },
				uFillRange: { value: new THREE.Vector2(0, 0) },
				uArrowMap: { value: this.arrowTexture },
				uArrowDrop: { value: ARROW_LOW_ROWS },
				uAccentPrev: { value: TRICOLOR_CHEVRON.colors[0].clone() },
				uAccentNext: { value: TRICOLOR_CHEVRON.colors[0].clone() },
				uAccentProgress: { value: 1 },
				uFadeCols: { value: FADE_COLS },
				uColor0: { value: TRICOLOR_CHEVRON.colors[0] },
				uColor1: { value: TRICOLOR_CHEVRON.colors[1] },
				uColor2: { value: TRICOLOR_CHEVRON.colors[2] },
				...maskUniforms,
			},
		});

		// The strip hangs from the bottom of the ribbon face, overlapping it by `border` px.
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const yTop = -faceHeight * 0.5 + PH4_FOOTER_PX.border * worldPerPx;
		const geometry = buildHeaderGeometry(
			sampler,
			PH4_FOOTER_PX.left,
			PH4_FOOTER_PX.width,
			radialThickness,
			faceHeight,
			{ yBot: yTop - PH4_FOOTER_PX.height * worldPerPx, yTop },
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.55;
		void this.bake();
	}

	private bakeLabel(label: string, includeArrow: boolean) {
		const { rows, scratchCols } = MARQUEE;
		const scratch = new Uint8Array(scratchCols * rows * 4);
		const maxCol = bakeLuminatorLine({ text: label, rgb: [0, 0, 0], startRow: 0 }, scratch, { cols: scratchCols, rows });
		let lastTextRow = 0;
		for (let i = 3; i < scratch.length; i += 4) {
			if (scratch[i]) lastTextRow = Math.max(lastTextRow, Math.floor(i / 4 / scratchCols));
		}

		const textCols = maxCol + 1;
		const arrowLeft = textCols + MARQUEE.gapBeforeArrowCols;
		const tileCols = includeArrow
			? arrowLeft + ARROW_SIZE + MARQUEE.gapAfterArrowCols
			: textCols + MARQUEE.gapBeforeArrowCols + MARQUEE.gapAfterArrowCols;
		const underlineRow = lastTextRow + 1 + MARQUEE.underlineGapRows;
		// Cap height, gap and underline are centred in the strip.
		const top = Math.max(0, Math.floor((rows - (underlineRow + 1)) / 2));

		const cellsData = new Uint8Array(tileCols * rows * 4);
		const light = (col: number, row: number) => {
			if (col < 0 || col >= tileCols || row < 0 || row >= rows) return;
			cellsData[(row * tileCols + col) * 4 + 3] = 255;
		};
		for (let row = 0; row <= lastTextRow; row++) {
			for (let col = 0; col < textCols; col++) {
				if (scratch[(row * scratchCols + col) * 4 + 3]) light(col, row + top);
			}
		}
		if (includeArrow) {
			for (let col = 0; col < tileCols; col++) light(col, underlineRow + top);
		}

		// The arrows have a map of their own so the shader can slide them without moving the label or underline.
		const arrowsData = new Uint8Array(tileCols * rows * 4);
		if (includeArrow) {
			for (let row = 0; row < ARROW_SIZE; row++) {
				for (let col = 0; col < ARROW_SIZE; col++) {
					if (isArrowCell(col, row)) arrowsData[((top + row) * tileCols + arrowLeft + col) * 4 + 3] = 255;
				}
			}
		}
		const arrows = new THREE.DataTexture(arrowsData, tileCols, rows, THREE.RGBAFormat);
		arrows.needsUpdate = true;
		const cells = new THREE.DataTexture(cellsData, tileCols, rows, THREE.RGBAFormat);
		cells.needsUpdate = true;
		return { cells, arrows, tileCols };
	}

	private applyActiveTile() {
		const tile = this.viewing ? this.viewingTile : this.idleTile;
		if (!tile) return;
		this.tileCols = tile.tileCols;
		this.material.uniforms.uCellsMap.value = tile.cells;
		this.material.uniforms.uArrowMap.value = tile.arrows;
		this.material.uniforms.uTileSize.value.set(tile.tileCols, MARQUEE.rows);
		this.onUpdate();
	}

	private async bake() {
		await loadLuminatorFont();
		if (this.disposed) return;

		this.idleTile = this.bakeLabel(LABEL_IDLE, true);
		this.viewingTile = this.bakeLabel(LABEL_VIEWING, false);
		this.cellsTexture.dispose();
		this.arrowTexture.dispose();
		this.applyActiveTile();
	}

	setViewing(viewing: boolean) {
		if (this.viewing === viewing) return;
		this.viewing = viewing;
		this.applyActiveTile();
	}

	private get fillAnimating() {
		return this.hovered ? this.fillStart > 0 || this.fillEnd < 1 || this.arrowRise < 1 : this.fillEnd > 0 || this.arrowRise > 0;
	}

	needsAnimation(visible: boolean): boolean {
		return !this.disposed && ((!this.reducedMotion && visible) || this.fillAnimating);
	}

	/** The hover fill sweeps in from the left while hovered, and out the right side once the pointer leaves. */
	setHover(hovered: boolean) {
		if (hovered === this.hovered) return;
		this.hovered = hovered;
		if (this.reducedMotion) {
			this.fillStart = 0;
			this.fillEnd = hovered ? 1 : 0;
			this.arrowRise = hovered ? 1 : 0;
			this.syncFill();
		}
		this.onUpdate();
	}

	private syncFill() {
		const range = this.material.uniforms.uFillRange.value as THREE.Vector2;
		range.set(easeInOut(this.fillStart), easeInOut(this.fillEnd));
		this.material.uniforms.uArrowDrop.value = Math.round((1 - easeInOut(this.arrowRise)) * ARROW_LOW_ROWS);
	}

	update(now: number, visible: boolean): boolean {
		if (!this.needsAnimation(visible)) {
			this.lastNow = -Infinity;
			return false;
		}
		const dt = this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 33) : 16;
		this.lastNow = now;
		let changed = false;

		if (this.fillAnimating && !this.reducedMotion) {
			const step = dt / WIPE_MS;
			this.fillEnd = Math.min(1, this.fillEnd + step);
			this.fillStart = this.hovered ? Math.max(0, this.fillStart - step) : Math.min(this.fillEnd, this.fillStart + step);
			if (!this.hovered && this.fillStart >= 1) this.fillStart = this.fillEnd = 0;
			const rise = dt / ARROW_RISE_MS;
			this.arrowRise = this.hovered ? Math.min(1, this.arrowRise + rise) : Math.max(0, this.arrowRise - rise);
			this.syncFill();
			changed = true;
		}

		if (!this.reducedMotion && visible) {
			this.marqueeOffsetCols =
				(this.marqueeOffsetCols + (dt / 1000) * (MARQUEE.pxPerSecond / MARQUEE.pitch)) % (this.tileCols * 3);
			changed = this.stepAccent(dt) || changed;
			const column = Math.floor(this.marqueeOffsetCols);
			const uniform = this.material.uniforms.uMarqueeOffset;
			if (uniform.value !== column) {
				uniform.value = column;
				changed = true;
			}
		}
		return changed;
	}

	/** Starts a left-to-right colour fade every `ACCENT_EVERY_MS`, handing the label on to the next tricolor. */
	private stepAccent(dt: number) {
		const { uAccentPrev, uAccentNext, uAccentProgress } = this.material.uniforms;
		const colors = TRICOLOR_CHEVRON.colors;
		this.accentMs = (this.accentMs + dt) % ACCENT_EVERY_MS;
		const progress = Math.min(1, this.accentMs / ACCENT_WAVE_MS);
		if (progress === 0 || (progress === 1 && uAccentProgress.value === 1)) return false;
		if (uAccentProgress.value === 1) {
			// A new wave: the colour the label ended on is the one it fades away from.
			uAccentPrev.value.copy(colors[this.accentIndex]);
			this.accentIndex = (this.accentIndex + 1) % colors.length;
			uAccentNext.value.copy(colors[this.accentIndex]);
		}
		uAccentProgress.value = progress;
		return true;
	}

	/** Whether the pointer is over the strip and nothing nearer hides it. */
	hitTest(clientX: number, clientY: number, canvas: HTMLCanvasElement, camera: THREE.Camera, occluders: THREE.Object3D[]): boolean {
		const rect = canvas.getBoundingClientRect();
		if (!rect.width || !rect.height) return false;
		if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return false;
		this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
		this.raycaster.setFromCamera(this.pointer, camera);
		const [hit] = this.raycaster.intersectObject(this.mesh);
		if (!hit) return false;
		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return !(occluder && occluder.distance < hit.distance - 1e-4);
	}

	open() {
		this.link.click();
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.cellsTexture.dispose();
		this.arrowTexture.dispose();
		this.idleTile?.cells.dispose();
		this.idleTile?.arrows.dispose();
		this.viewingTile?.cells.dispose();
		this.viewingTile?.arrows.dispose();
	}
}
