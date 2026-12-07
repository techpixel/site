import * as THREE from 'three';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Figma 17:635 ("PH2"): 1705px wide section directly after PH1 (left = 1705),
// rendering the 13 static white ">" chevrons using the exact same circular LED pixel
// grid as HeadlineDotMatrixOverlay (Luminator 8X16: 3.111px x 3.143px pitch, dotRadius 0.4).
const PANEL = {
	left: 1705,
	top: 12,
	width: 1705,
	height: 176,
	// Matches PH1 headline-dotmatrix.ts (1008 / 324 = 3.1111px, 176 / 56 = 3.1429px)
	cols: 548,
	rows: 56,
	dotRadius: 0.4,
	// Each chevron macro-dot occupies a 7x7 LED pitch (6x6 lit LEDs + 1-LED dark gap):
	// 13 chevrons * 6 macro-cols => 76 active macro-cols => 76*7 - 1 = 531 LED cols (1652.1px)
	// 7 macro-rows => 7*7 - 1 = 48 LED rows (150.9px), centered with 4-row margin top & bottom
	macroPitch: 7,
	macroLit: 6,
	startLedCol: 9,
	startLedRow: 4,
	activeMacroCols: 76,
	activeMacroRows: 7,
	// Scroll-linked lighting frontier (in active LED columns, 0..530):
	// At scroll = 0, frontier sits at col 13 (middle of arrow #0) with rampHalfWidth = 26,
	// so arrow #0 is half-lit (~72% -> 28%, avg 50%) while arrows #1..#12 (col >= 42) stay off.
	litStartCol: 13,
	litEndCol: 560,
	litRampHalfWidth: 26,
	revealEndRad: 1.65,
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform vec2 uGridSize;
uniform float uDotRadius;
uniform float uMacroPitch;
uniform float uMacroLit;
uniform vec2 uStartLed;
uniform vec2 uActiveMacros;
uniform float uLitFront;
uniform float uLitRampHalfWidth;
varying vec2 vUv;

void main() {
	// Physical LED dot-matrix coordinates matching HeadlineDotMatrixOverlay (top-down rows)
	vec2 gridPos = vec2(vUv.x * uGridSize.x, (1.0 - vUv.y) * uGridSize.y);
	float colIdx = floor(gridPos.x);
	float rowIdx = floor(gridPos.y);

	vec2 relLed = vec2(colIdx, rowIdx) - uStartLed;
	if (relLed.x < 0.0 || relLed.y < 0.0) discard;

	float macroCol = floor(relLed.x / uMacroPitch);
	float macroRow = floor(relLed.y / uMacroPitch);
	if (
		macroCol >= uActiveMacros.x ||
		macroRow >= uActiveMacros.y
	) {
		discard;
	}

	// 1-LED dark gap between adjacent macro-dots so chevron blocks stay crisp
	float subX = mod(relLed.x, uMacroPitch);
	float subY = mod(relLed.y, uMacroPitch);
	if (subX >= uMacroLit || subY >= uMacroLit) discard;

	// Chamfer the 4 outer corner LEDs of each 6x6 macro-block to echo the Doto rounded dot shape
	bool isCorner =
		(subX < 0.5 || subX > uMacroLit - 1.5) &&
		(subY < 0.5 || subY > uMacroLit - 1.5);
	if (isCorner) discard;

	// 13 ">" chevrons (period 6 macro-columns, 7 macro-rows tall)
	float localMacroCol = mod(macroCol, 6.0);
	float chevronCol = 3.0 - abs(macroRow - 3.0);
	if (abs(localMacroCol - chevronCol) > 0.25) discard;

	// Per-LED-column brightness ramp driven by scroll (first arrow starts half-lit; subsequent arrows light up on scroll)
	float lit = 1.0 - smoothstep(
		uLitFront - uLitRampHalfWidth,
		uLitFront + uLitRampHalfWidth,
		relLed.x
	);
	if (lit < 0.01) discard;

	// Exact same per-fragment circular LED dot SDF as HeadlineDotMatrixOverlay
	vec2 cellLocal = fract(gridPos) - 0.5;
	float dotDist = length(cellLocal);
	float dotAa = max(fwidth(dotDist) * 0.85, 0.025);
	float dotMask = 1.0 - smoothstep(uDotRadius - dotAa, uDotRadius + dotAa, dotDist);
	if (dotMask < 0.01) discard;

	gl_FragColor = vec4(vec3(lit), dotMask);
}
`;

function buildArrowsGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = PANEL.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(PANEL.left + PANEL.width) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (PANEL.width * worldPerPx);
	const subdivisions = 128;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0022;

		const yTop = halfB - (PANEL.top / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB - ((PANEL.top + PANEL.height) / RIBBON_HEIGHT_PX) * faceHeight;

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

export class Ph2ArrowsOverlay {
	readonly mesh: THREE.Mesh;
	private readonly material: THREE.ShaderMaterial;

	constructor(
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uGridSize: { value: new THREE.Vector2(PANEL.cols, PANEL.rows) },
				uDotRadius: { value: PANEL.dotRadius },
				uMacroPitch: { value: PANEL.macroPitch },
				uMacroLit: { value: PANEL.macroLit },
				uStartLed: {
					value: new THREE.Vector2(PANEL.startLedCol, PANEL.startLedRow),
				},
				uActiveMacros: {
					value: new THREE.Vector2(
						PANEL.activeMacroCols,
						PANEL.activeMacroRows,
					),
				},
				uLitFront: { value: PANEL.litStartCol },
				uLitRampHalfWidth: { value: PANEL.litRampHalfWidth },
			},
		});

		const geometry = buildArrowsGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.5;
	}

	setScrollAngle(scrollAngle: number) {
		const progress = THREE.MathUtils.clamp(
			scrollAngle / PANEL.revealEndRad,
			0,
			1,
		);
		this.material.uniforms.uLitFront.value = THREE.MathUtils.lerp(
			PANEL.litStartCol,
			PANEL.litEndCol,
			progress,
		);
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.mesh.geometry.dispose();
		this.mesh.geometry = buildArrowsGeometry(
			sampler,
			radialThickness,
			faceHeight,
		);
	}

	dispose() {
		this.mesh.geometry.dispose();
		this.material.dispose();
	}
}
