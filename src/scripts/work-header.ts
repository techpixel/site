import * as THREE from 'three';
import {
	bakeLuminatorLine,
	LED_DOT_MASK_GLSL,
	LED_GRID,
	loadLuminatorFont,
} from './dot-matrix';
import {
	PH3_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// The Work marquee spans PH3 from the end of the arrows to the start of the divider.
const HEADER = {
	widthPx: PH3_SECTION_PX.right - PH3_SECTION_PX.left,
	heightPx: 60,
	// Overlap the top edge of the black ribbon by the border width.
	borderPx: 4,
	// Scroll choreography (rad)
} as const;

const MARQUEE = {
	cols: 59,
	rows: Math.floor(HEADER.heightPx / LED_GRID.pitchY),
	initialOffsetCols: 3,
	colsPerSecond: 18,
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

const FRONT_FRAG_SHADER = /* glsl */ `
uniform sampler2D uCellsMap;
uniform vec2 uHeaderSize;
uniform vec2 uTileSize;
uniform vec2 uDotPitch;
uniform float uDotRadius;
uniform float uBorder;
uniform float uRise;
uniform float uMarqueeOffset;
varying vec2 vUv;

${LED_DOT_MASK_GLSL}

void main() {
	if (uRise <= 0.001) discard;

	// Slide up out from behind the top edge of the black ribbon (vUv.y = 0 at ribbon top)
	float srcV = vUv.y + (1.0 - uRise);
	if (srcV > 1.0) discard;

	vec2 headerPx = vec2(vUv.x, 1.0 - srcV) * uHeaderSize;

	// Crop the marquee to the inside of the black border.
	vec2 edge = min(headerPx, uHeaderSize - headerPx);
	float edgeDist = min(edge.x, edge.y);
	float borderAa = max(fwidth(edgeDist) * 0.75, 0.35);
	float innerMask = smoothstep(uBorder - borderAa, uBorder + borderAa, edgeDist);

	vec2 gridPos = headerPx / uDotPitch;
	vec2 cell = floor(gridPos);
	cell.x = mod(cell.x + uMarqueeOffset, uTileSize.x);
	float lit = texture2D(uCellsMap, (cell + 0.5) / uTileSize).a;
	float dotMask = ledDotMask(gridPos, uDotRadius);
	gl_FragColor = vec4(vec3(lit * dotMask * innerMask), 1.0);
}
`;

const BACK_FRAG_SHADER = /* glsl */ `
uniform float uRise;
varying vec2 vUv;

void main() {
	if (uRise <= 0.001) discard;
	if (vUv.y > uRise) discard;
	gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

function buildHeaderGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
	surfaceOffsetDelta: number,
	flipWinding: boolean,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = PH3_SECTION_PX.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		PH3_SECTION_PX.right * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (HEADER.widthPx * worldPerPx);
	const subdivisions = 84;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + surfaceOffsetDelta;

		const yBot = halfB - HEADER.borderPx * worldPerPx;
		const yTop = yBot + HEADER.heightPx * worldPerPx;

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
			if (flipWinding) {
				positions.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
				uvs.push(ua, va, uc, vc, ub, vb);
			} else {
				positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
				uvs.push(ua, va, ub, vb, uc, vc);
			}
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
	readonly group = new THREE.Group();
	private readonly frontMesh: THREE.Mesh;
	private readonly backMesh: THREE.Mesh;
	private readonly cellData = new Uint8Array(MARQUEE.cols * MARQUEE.rows * 4);
	private readonly cellsTexture: THREE.DataTexture;
	private readonly frontMaterial: THREE.ShaderMaterial;
	private readonly backMaterial: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private riseProgress = 0;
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

		const riseUniform = { value: 0 };

		this.frontMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRONT_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: {
				uRise: riseUniform,
				uCellsMap: { value: this.cellsTexture },
				uHeaderSize: { value: new THREE.Vector2(HEADER.widthPx, HEADER.heightPx) },
				uTileSize: { value: new THREE.Vector2(MARQUEE.cols, MARQUEE.rows) },
				uDotPitch: { value: new THREE.Vector2(LED_GRID.pitchX, LED_GRID.pitchY) },
				uDotRadius: { value: LED_GRID.dotRadius },
				uBorder: { value: HEADER.borderPx },
				uMarqueeOffset: { value: this.marqueeOffsetCols },
			},
		});

		this.backMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: BACK_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: { uRise: riseUniform },
		});

		const frontGeo = buildHeaderGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
			0.0014,
			false,
		);
		const backGeo = buildHeaderGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
			0.0006,
			true,
		);

		this.frontMesh = new THREE.Mesh(frontGeo, this.frontMaterial);
		this.backMesh = new THREE.Mesh(backGeo, this.backMaterial);
		this.frontMesh.renderOrder = 0.4;
		this.backMesh.renderOrder = 0.4;
		this.group.add(this.frontMesh, this.backMesh);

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
		const separator = (MARQUEE.separatorRow * MARQUEE.cols + MARQUEE.separatorCol) * 4;
		this.cellData.fill(255, separator, separator + 4);
		this.cellsTexture.needsUpdate = true;
		this.onUpdate?.();
	}

	setRise(progress: number) {
		this.riseProgress = progress;
		this.frontMaterial.uniforms.uRise.value = progress;
	}

	needsAnimation(): boolean {
		if (this.disposed || this.reducedMotion) return false;
		return this.riseProgress > 1e-4;
	}

	update(now: number): boolean {
		if (this.disposed || this.reducedMotion) return false;
		if (!this.needsAnimation()) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 33) : 16;
		this.lastNow = now;
		let dirty = false;

		if (this.riseProgress > 1e-4) {
			this.marqueeOffsetCols =
				(this.marqueeOffsetCols + (dt / 1000) * MARQUEE.colsPerSecond) % MARQUEE.cols;
			const uniform = this.frontMaterial.uniforms.uMarqueeOffset;
			const column = Math.floor(this.marqueeOffsetCols);
			if (uniform.value !== column) {
				uniform.value = column;
				dirty = true;
			}
		}

		if (!this.needsAnimation()) {
			this.lastNow = -Infinity;
		}
		return dirty;
	}

	dispose() {
		this.disposed = true;
		this.frontMesh.geometry.dispose();
		this.backMesh.geometry.dispose();
		this.frontMaterial.dispose();
		this.backMaterial.dispose();
		this.cellsTexture.dispose();
		this.group.remove(this.frontMesh, this.backMesh);
	}
}
