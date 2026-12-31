import * as THREE from 'three';
import {
	bakeLuminatorLine,
	LED_DOT_MASK_GLSL,
	LED_GRID,
	loadLuminatorFont,
	TRICOLOR_CHEVRON,
} from '../dot-matrix';
import {
	createProjectMaskUniforms,
	PROJECT_MOSAIC_MASKS_GLSL,
	type ProjectMaskUniforms,
} from '../horizons-mask';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from '../ribbon-content';

export const SECTION_HEADER_PX = {
	height: 60,
	border: 4,
	extraTop: 56, // height - border raised above the standard 200px ribbon top
} as const;

export interface SectionHeaderSpec {
	label: string;
	leftPx: number;
	widthPx: number;
	/** Portals this header stays visible over, taking on their header color. */
	invertMask?: ProjectMaskUniforms;
	/** Portals that cover this header. */
	hideMask?: ProjectMaskUniforms;
}

/** The marquee LEDs' radius, as a fraction of the LED pitch. */
export const SECTION_HEADER_DOT_RADIUS = 0.45;

const MARQUEE = {
	scratchCols: 256,
	gapBeforeDotCols: 7,
	dotWidthCols: 4,
	gapAfterDotCols: 6,
	rows: Math.floor(SECTION_HEADER_PX.height / LED_GRID.pitchY),
	initialOffsetCols: 3,
	colsPerSecond: 18,
	dotRadius: SECTION_HEADER_DOT_RADIUS,
	textStartRow: 2,
	separatorRow: 10,
} as const;

export const HEADER_VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const HEADER_FRAG_SHADER = /* glsl */ `
uniform sampler2D uCellsMap;
uniform vec2 uHeaderSize;
uniform vec2 uTileSize;
uniform vec2 uDotPitch;
uniform float uDotRadius;
uniform float uBorder;
uniform float uMarqueeOffset;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform float uUseInvertMask;
varying vec2 vUv;

${LED_DOT_MASK_GLSL}
${PROJECT_MOSAIC_MASKS_GLSL}

void main() {
	vec2 headerPx = vec2(vUv.x, 1.0 - vUv.y) * uHeaderSize;

	// Keep LED dots padded inside the 4px margin of the raised black spiral section
	vec2 edge = min(headerPx, uHeaderSize - headerPx);
	float edgeDist = min(edge.x, edge.y);
	float borderAa = max(fwidth(edgeDist) * 0.75, 0.35);
	float innerMask = smoothstep(uBorder - borderAa, uBorder + borderAa, edgeDist);
	if (innerMask < 0.01) discard;

	vec2 gridPos = headerPx / uDotPitch;
	vec2 cell = floor(gridPos);
	float shiftedX = cell.x + uMarqueeOffset;
	float tileIdx = floor(shiftedX / uTileSize.x);
	cell.x = mod(shiftedX, uTileSize.x);
	vec4 sampleCell = texture2D(uCellsMap, (cell + 0.5) / uTileSize);
	float dotMask = ledDotMask(gridPos, uDotRadius);
	float alpha = sampleCell.a * dotMask * innerMask;
	if (alpha < 0.01) discard;

	float colorSlot = mod(mod(tileIdx, 3.0) + 3.0, 3.0);
	vec3 tileColor = colorSlot < 0.5 ? uColor0 : (colorSlot < 1.5 ? uColor1 : uColor2);
	vec3 ledColor = sampleCell.r > 0.5 ? tileColor : vec3(1.0);
	if (uUseInvertMask > 0.5) {
		ledColor = projectMosaicHeaderColor(gl_FragCoord.xy, ledColor);
	} else if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) {
		discard;
	}
	float opacity = uUseInvertMask > 0.5 ? projectMosaicEdgeOpacity(gl_FragCoord.xy) : 1.0;
	gl_FragColor = vec4(ledColor, alpha * opacity);
}
`;

/** Vertical extent of a strip, in world units from the ribbon face's centre line. */
export interface HeaderBand {
	yBot: number;
	yTop: number;
}

export function buildHeaderGeometry(
	sampler: OutwardSurfaceSampler,
	leftPx: number,
	widthPx: number,
	radialThickness: number,
	faceHeight: number,
	band?: HeaderBand,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = leftPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(leftPx + widthPx) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (widthPx * worldPerPx);
	const subdivisions = 84;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0022;

		const yBot = band?.yBot ?? halfB - SECTION_HEADER_PX.border * worldPerPx;
		const yTop = band?.yTop ?? yBot + SECTION_HEADER_PX.height * worldPerPx;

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

export class SectionHeaderOverlay {
	readonly mesh: THREE.Mesh;
	private readonly label: string;
	private cellsTexture: THREE.DataTexture;
	private readonly material: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private colorCycleCols = 3;
	private marqueeOffsetCols: number = MARQUEE.initialOffsetCols;
	private lastNow = -Infinity;
	private disposed = false;

	constructor(
		spec: SectionHeaderSpec,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.label = spec.label;
		this.onUpdate = onUpdate;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		this.cellsTexture = new THREE.DataTexture(
			new Uint8Array(1 * MARQUEE.rows * 4),
			1,
			MARQUEE.rows,
			THREE.RGBAFormat,
		);
		this.cellsTexture.needsUpdate = true;

		const maskUniforms = spec.invertMask ?? spec.hideMask ?? createProjectMaskUniforms();
		this.material = new THREE.ShaderMaterial({
			vertexShader: HEADER_VERT_SHADER,
			fragmentShader: HEADER_FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uCellsMap: { value: this.cellsTexture },
				uHeaderSize: {
					value: new THREE.Vector2(spec.widthPx, SECTION_HEADER_PX.height),
				},
				uTileSize: { value: new THREE.Vector2(1, MARQUEE.rows) },
				uDotPitch: { value: new THREE.Vector2(LED_GRID.pitchX, LED_GRID.pitchY) },
				uDotRadius: { value: MARQUEE.dotRadius },
				uBorder: { value: SECTION_HEADER_PX.border },
				uMarqueeOffset: { value: this.marqueeOffsetCols },
				uColor0: { value: TRICOLOR_CHEVRON.colors[0] },
				uColor1: { value: TRICOLOR_CHEVRON.colors[1] },
				uColor2: { value: TRICOLOR_CHEVRON.colors[2] },
				uUseInvertMask: { value: spec.invertMask ? 1 : 0 },
				...maskUniforms,
			},
		});

		const geometry = buildHeaderGeometry(
			initialSampler,
			spec.leftPx,
			spec.widthPx,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.55;

		void this.bakeMarquee();
	}

	private async bakeMarquee() {
		await loadLuminatorFont();
		if (this.disposed) return;

		const scratch = new Uint8Array(MARQUEE.scratchCols * MARQUEE.rows * 4);
		const maxCol = bakeLuminatorLine(
			{ text: this.label, rgb: [255, 255, 255], startRow: MARQUEE.textStartRow },
			scratch,
			{ cols: MARQUEE.scratchCols, rows: MARQUEE.rows },
		);

		const textCols = maxCol + 1;
		const dotLeft = textCols + MARQUEE.gapBeforeDotCols;
		const tileCols = Math.min(
			MARQUEE.scratchCols,
			dotLeft + MARQUEE.dotWidthCols + MARQUEE.gapAfterDotCols,
		);

		const cellData = new Uint8Array(tileCols * MARQUEE.rows * 4);
		for (let row = 0; row < MARQUEE.rows; row++) {
			const srcOffset = row * MARQUEE.scratchCols * 4;
			const dstOffset = row * tileCols * 4;
			cellData.set(
				scratch.subarray(srcOffset, srcOffset + tileCols * 4),
				dstOffset,
			);
		}

		// Rounded 4x4 LED separator dot (r=0 signals neutral white in the fragment shader)
		for (let dy = 0; dy < MARQUEE.dotWidthCols; dy++) {
			for (let dx = 0; dx < MARQUEE.dotWidthCols; dx++) {
				if ((dx === 0 || dx === 3) && (dy === 0 || dy === 3)) continue;
				const row = MARQUEE.separatorRow - 2 + dy;
				const col = dotLeft + dx;
				if (row < 0 || row >= MARQUEE.rows || col < 0 || col >= tileCols) continue;
				const idx = (row * tileCols + col) * 4;
				cellData[idx] = 0;
				cellData[idx + 1] = 0;
				cellData[idx + 2] = 0;
				cellData[idx + 3] = 255;
			}
		}

		const nextTexture = new THREE.DataTexture(
			cellData,
			tileCols,
			MARQUEE.rows,
			THREE.RGBAFormat,
		);
		nextTexture.needsUpdate = true;

		this.cellsTexture.dispose();
		this.cellsTexture = nextTexture;
		this.colorCycleCols = tileCols * 3;
		this.material.uniforms.uCellsMap.value = nextTexture;
		this.material.uniforms.uTileSize.value.set(tileCols, MARQUEE.rows);
		this.onUpdate?.();
	}

	needsAnimation(visible: boolean): boolean {
		return !this.disposed && !this.reducedMotion && visible;
	}

	update(now: number, visible = true): boolean {
		if (!this.needsAnimation(visible)) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 33) : 16;
		this.lastNow = now;

		this.marqueeOffsetCols =
			(this.marqueeOffsetCols + (dt / 1000) * MARQUEE.colsPerSecond) %
			this.colorCycleCols;
		const uniform = this.material.uniforms.uMarqueeOffset;
		const column = Math.floor(this.marqueeOffsetCols);
		if (uniform.value !== column) {
			uniform.value = column;
			return true;
		}
		return false;
	}

	dispose() {
		this.disposed = true;
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.cellsTexture.dispose();
	}
}
