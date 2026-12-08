import * as THREE from 'three';
import {
	bakeLuminatorLine,
	LED_DOT_MASK_GLSL,
	LED_GRID,
	loadLuminatorFont,
	TRICOLOR_CHEVRON,
} from './dot-matrix';
import {
	PH3_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

export const WORK_HEADER_PX = {
	width: PH3_SECTION_PX.right - PH3_SECTION_PX.left,
	height: 60,
	border: 4,
	extraTop: 56, // height - border raised above the standard 200px ribbon top
} as const;

const MARQUEE = {
	cols: 59,
	colorCycleCols: 59 * 3,
	rows: Math.floor(WORK_HEADER_PX.height / LED_GRID.pitchY),
	initialOffsetCols: 3,
	colsPerSecond: 18,
	dotRadius: 0.45,
	textStartRow: 2,
	separatorCol: 51,
	separatorRow: 10,
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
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
varying vec2 vUv;

${LED_DOT_MASK_GLSL}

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
	gl_FragColor = vec4(ledColor, alpha);
}
`;

function buildHeaderGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = PH3_SECTION_PX.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		PH3_SECTION_PX.right * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (WORK_HEADER_PX.width * worldPerPx);
	const subdivisions = 84;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0022;

		const yBot = halfB - WORK_HEADER_PX.border * worldPerPx;
		const yTop = yBot + WORK_HEADER_PX.height * worldPerPx;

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

export class WorkHeaderOverlay {
	readonly mesh: THREE.Mesh;
	private readonly cellData = new Uint8Array(MARQUEE.cols * MARQUEE.rows * 4);
	private readonly cellsTexture: THREE.DataTexture;
	private readonly material: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private marqueeOffsetCols: number = MARQUEE.initialOffsetCols;
	private lastNow = -Infinity;
	private disposed = false;

	constructor(
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		this.cellsTexture = new THREE.DataTexture(
			this.cellData,
			MARQUEE.cols,
			MARQUEE.rows,
			THREE.RGBAFormat,
		);
		this.cellsTexture.needsUpdate = true;

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uCellsMap: { value: this.cellsTexture },
				uHeaderSize: {
					value: new THREE.Vector2(WORK_HEADER_PX.width, WORK_HEADER_PX.height),
				},
				uTileSize: { value: new THREE.Vector2(MARQUEE.cols, MARQUEE.rows) },
				uDotPitch: { value: new THREE.Vector2(LED_GRID.pitchX, LED_GRID.pitchY) },
				uDotRadius: { value: MARQUEE.dotRadius },
				uBorder: { value: WORK_HEADER_PX.border },
				uMarqueeOffset: { value: this.marqueeOffsetCols },
				uColor0: { value: TRICOLOR_CHEVRON.colors[0] },
				uColor1: { value: TRICOLOR_CHEVRON.colors[1] },
				uColor2: { value: TRICOLOR_CHEVRON.colors[2] },
			},
		});

		const geometry = buildHeaderGeometry(
			initialSampler,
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

		bakeLuminatorLine(
			{ text: 'WORK', rgb: [255, 255, 255], startRow: MARQUEE.textStartRow },
			this.cellData,
			MARQUEE,
		);
		// Rounded 4x4 LED separator dot (r=0 signals neutral white in the fragment shader)
		for (let dy = 0; dy < 4; dy++) {
			for (let dx = 0; dx < 4; dx++) {
				if ((dx === 0 || dx === 3) && (dy === 0 || dy === 3)) continue;
				const row = MARQUEE.separatorRow - 2 + dy;
				const col = MARQUEE.separatorCol - 2 + dx;
				const idx = (row * MARQUEE.cols + col) * 4;
				this.cellData[idx] = 0;
				this.cellData[idx + 1] = 0;
				this.cellData[idx + 2] = 0;
				this.cellData[idx + 3] = 255;
			}
		}
		this.cellsTexture.needsUpdate = true;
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
			MARQUEE.colorCycleCols;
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
