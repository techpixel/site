import * as THREE from 'three';
import {
	LED_DOT_MASK_GLSL,
	LED_GRID,
	TRICOLOR_CHEVRON,
	TRICOLOR_CHEVRON_GLSL,
	type TricolorMarqueeClock,
} from './dot-matrix';
import { HEADLINE_PANEL_PX } from './headline-dotmatrix';
import {
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Starts immediately at the right edge of the PH1 dot matrix (1691px = col 324) so when PH1
// fades into tricolor arrows, PH1 + bridge + PH2 form a single continuous LED chevron marquee.
const PANEL = {
	left: HEADLINE_PANEL_PX.left + HEADLINE_PANEL_PX.width,
	top: 12,
	width: PH2_SECTION_PX.right - (HEADLINE_PANEL_PX.left + HEADLINE_PANEL_PX.width),
	height: 176,
	rows: 56,
	baseCol: HEADLINE_PANEL_PX.cols,
	bridgeCols: (PH2_SECTION_PX.left - (HEADLINE_PANEL_PX.left + HEADLINE_PANEL_PX.width)) / LED_GRID.pitchX,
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
uniform float uBaseCol;
uniform float uBridgeCols;
uniform float uJoinProgress;
uniform float uShiftLed;
uniform float uShiftFrac;
uniform float uArrowWindowStartCol;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
varying vec2 vUv;

${LED_DOT_MASK_GLSL}
${TRICOLOR_CHEVRON_GLSL}

void main() {
	// Physical LED dot-matrix coordinates matching HeadlineDotMatrixOverlay (top-down rows)
	vec2 gridPos = vec2(vUv.x * uGridSize.x, (1.0 - vUv.y) * uGridSize.y);
	float bridgeMask = gridPos.x < uBridgeCols ? uJoinProgress : 1.0;
	if (bridgeMask < 0.01) discard;

	float dotMask = ledDotMask(gridPos, uDotRadius);
	if (dotMask < 0.01) discard;

	vec4 arrow = sampleTricolorChevron(
		uBaseCol + floor(gridPos.x),
		floor(gridPos.y),
		uArrowWindowStartCol,
		uBaseCol + uGridSize.x,
		0.0,
		uShiftLed,
		uShiftFrac,
		uColor0,
		uColor1,
		uColor2
	);
	float alpha = dotMask * arrow.a * bridgeMask;
	if (alpha < 0.01) discard;

	gl_FragColor = vec4(arrow.rgb, alpha);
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
	const subdivisions = 160;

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
				uGridSize: { value: new THREE.Vector2(PANEL.width / LED_GRID.pitchX, PANEL.rows) },
				uDotRadius: { value: LED_GRID.dotRadius },
				uBaseCol: { value: PANEL.baseCol },
				uBridgeCols: { value: PANEL.bridgeCols },
				uJoinProgress: { value: 0 },
				uShiftLed: { value: 0 },
				uShiftFrac: { value: 0 },
				uArrowWindowStartCol: { value: PANEL.baseCol + PANEL.bridgeCols },
				uColor0: { value: TRICOLOR_CHEVRON.colors[0] },
				uColor1: { value: TRICOLOR_CHEVRON.colors[1] },
				uColor2: { value: TRICOLOR_CHEVRON.colors[2] },
			},
		});

		const geometry = buildArrowsGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.55;
	}

	setArrowWindowStart(windowStartCol: number) {
		this.material.uniforms.uArrowWindowStartCol.value = windowStartCol;
	}

	setJoinProgress(progress: number) {
		this.material.uniforms.uJoinProgress.value = progress;
	}

	syncMarquee(clock: TricolorMarqueeClock) {
		this.material.uniforms.uShiftLed.value = clock.intCol;
		this.material.uniforms.uShiftFrac.value = clock.fracCol;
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
