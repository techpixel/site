import * as THREE from 'three';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from './ribbon-content';

// Figma 19:1053 ("DVD1"): 894x200 divider directly after PH3 (PH1=1705 + PH2=1705 + PH3=1690 = 5100),
// containing an 878x184 rounded (8px) card at (8, 8) with a 4px white border and 45-deg white stripes.
const DVD1_LEFT_PX = 5100;
const PANEL = {
	left: DVD1_LEFT_PX + 8,
	top: 8,
	width: 878,
	height: 184,
	radius: 8,
	borderWidth: 4,
	// Measured 1:1 from Figma 19:1053: 23px white band + 42.5px black gap = 65.5px horizontal tile
	tilePx: 65.5,
	stripeWidthPx: 23,
} as const;

// Heavy grab-and-fling stripe physics ported directly from main:src/components/Sidebar.astro
const PHYSICS = {
	driftPxPerMs: PANEL.tilePx / 3000, // Calm steady drift (~3s per tile)
	pull: 0.00012, // Spring stiffness toward pointer (per ms^2)
	damp: 0.018, // Slightly underdamped spring damping while held (per ms)
	coastMs: 900, // Time constant for released fling momentum to decay back to drift
	topSpeedPxPerMs: 0.8, // Heavy top speed cap (px/ms)
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform vec2 uSize;
uniform float uRadius;
uniform float uBorder;
uniform float uTile;
uniform float uStripeWidth;
uniform float uPhase;
varying vec2 vUv;

void main() {
	// Top-down local pixels inside 878x184
	vec2 px = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);
	vec2 halfSize = uSize * 0.5;
	vec2 q = abs(px - halfSize) - (halfSize - uRadius);
	float outerDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;

	float aa = max(fwidth(outerDist), 0.5);
	float outerAlpha = 1.0 - smoothstep(-aa, aa, outerDist);
	if (outerAlpha < 0.01) discard;

	// 4px solid white inner border (smoothly antialiased)
	float borderMask = smoothstep(-uBorder - aa, -uBorder + aa, outerDist);

	// 45-degree diagonal "/" stripes: constant along (px.x + px.y), sliding with uPhase
	float diag = px.x + px.y - uPhase;
	float pos = mod(diag, uTile);
	float stripeAa = max(fwidth(diag) * 0.85, 0.75);

	// Antialiased stripe coverage across both 0 and uStripeWidth boundaries (including tile wrap)
	float enterEdge = smoothstep(-stripeAa, stripeAa, pos);
	float exitEdge = 1.0 - smoothstep(uStripeWidth - stripeAa, uStripeWidth + stripeAa, pos);
	float wrapEdge = smoothstep(uTile - stripeAa, uTile + stripeAa, pos);
	float stripeMask = clamp(enterEdge * exitEdge + wrapEdge, 0.0, 1.0);

	float white = max(borderMask, stripeMask);
	gl_FragColor = vec4(vec3(white), outerAlpha);
}
`;

function buildDividerGeometry(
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
	const subdivisions = 72;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + 0.0024;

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

export class StripeDividerOverlay {
	readonly mesh: THREE.Mesh;
	private readonly material: THREE.ShaderMaterial;
	private readonly raycaster = new THREE.Raycaster();
	private readonly ndc = new THREE.Vector2();
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private phase = 0; // Unwrapped phase along x+y in px
	private target = 0;
	private velocity = 0; // px per ms
	private held = false;
	private pointerId: number | null = null;
	private lastX = 0;
	private lastY = 0;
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
		this.velocity = this.baseDrift;

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRAG_SHADER,
			transparent: true,
			depthWrite: false,
			uniforms: {
				uSize: { value: new THREE.Vector2(PANEL.width, PANEL.height) },
				uRadius: { value: PANEL.radius },
				uBorder: { value: PANEL.borderWidth },
				uTile: { value: PANEL.tilePx },
				uStripeWidth: { value: PANEL.stripeWidthPx },
				uPhase: { value: 0 },
			},
		});

		const geometry = buildDividerGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
		);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.renderOrder = 0.5;
	}

	private get baseDrift(): number {
		return this.reducedMotion ? 0 : PHYSICS.driftPxPerMs;
	}

	get isHeld(): boolean {
		return this.held;
	}

	private hitTest(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;

		this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		this.raycaster.setFromCamera(this.ndc, camera);

		const [hit] = this.raycaster.intersectObject(this.mesh, false);
		if (!hit) return false;

		const [occluder] = this.raycaster.intersectObjects(occluders, false);
		return !(occluder && occluder.distance < hit.distance - 1e-4);
	}

	handleHover(
		clientX: number,
		clientY: number,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		return this.hitTest(clientX, clientY, canvas, camera, occluders);
	}

	handlePointerDown(
		e: PointerEvent,
		canvas: HTMLCanvasElement,
		camera: THREE.Camera,
		occluders: THREE.Object3D[],
	): boolean {
		if (e.button !== 0 || this.disposed) return false;
		if (!this.hitTest(e.clientX, e.clientY, canvas, camera, occluders)) {
			return false;
		}
		e.preventDefault();
		try {
			canvas.setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors on synthetic pointer events
		}
		this.held = true;
		this.pointerId = e.pointerId;
		this.target = this.phase;
		this.lastX = e.clientX;
		this.lastY = e.clientY;
		this.onUpdate?.();
		return true;
	}

	handlePointerDrag(e: PointerEvent): boolean {
		if (!this.held) return false;
		const dx = e.clientX - this.lastX;
		const dy = e.clientY - this.lastY;
		this.lastX = e.clientX;
		this.lastY = e.clientY;

		// Stripes run at 45 deg (/), so dragging by (dx, dy) shifts phase by dx + dy
		this.target += dx + dy;
		if (this.reducedMotion) {
			this.phase = this.target;
			this.syncUniform();
		}
		this.onUpdate?.();
		return true;
	}

	handlePointerRelease(pointerId?: number, canvas?: HTMLCanvasElement): boolean {
		if (!this.held) return false;
		if (
			pointerId !== undefined &&
			this.pointerId !== null &&
			pointerId !== this.pointerId
		) {
			return false;
		}
		if (canvas && this.pointerId !== null) {
			try {
				if (canvas.hasPointerCapture(this.pointerId)) {
					canvas.releasePointerCapture(this.pointerId);
				}
			} catch {
				// Ignore release errors
			}
		}
		this.held = false;
		this.pointerId = null;
		this.onUpdate?.();
		return true;
	}

	private syncUniform() {
		const wrapped =
			((this.phase % PANEL.tilePx) + PANEL.tilePx) % PANEL.tilePx;
		this.material.uniforms.uPhase.value = wrapped;
	}

	needsAnimation(visible: boolean): boolean {
		if (this.disposed) return false;
		if (this.reducedMotion) return false;
		if (this.held) return true;
		if (Math.abs(this.velocity - this.baseDrift) > 0.003) return true;
		return visible;
	}

	update(now: number, visible: boolean): boolean {
		if (this.disposed || this.reducedMotion) return false;

		const coasting = Math.abs(this.velocity - this.baseDrift) > 0.003;
		if (!visible && !this.held && !coasting) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 32) : 0;
		this.lastNow = now;
		if (dt <= 0) return false;

		const base = this.baseDrift;
		if (this.held) {
			this.velocity +=
				(PHYSICS.pull * (this.target - this.phase) -
					PHYSICS.damp * this.velocity) *
				dt;
			this.velocity = Math.max(
				-PHYSICS.topSpeedPxPerMs,
				Math.min(PHYSICS.topSpeedPxPerMs, this.velocity),
			);
		} else if (coasting) {
			this.velocity =
				base + (this.velocity - base) * Math.exp(-dt / PHYSICS.coastMs);
			if (Math.abs(this.velocity - base) <= 0.003) {
				this.velocity = base;
			}
		} else {
			this.velocity = base;
		}

		this.phase += this.velocity * dt;
		// Keep unwrapped phase bounded when idle so float precision never drifts
		if (!this.held && Math.abs(this.phase) > PANEL.tilePx * 1000) {
			this.phase = ((this.phase % PANEL.tilePx) + PANEL.tilePx) % PANEL.tilePx;
		}
		this.syncUniform();
		return true;
	}

	rebuildGeometry(
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
	) {
		this.mesh.geometry.dispose();
		this.mesh.geometry = buildDividerGeometry(
			sampler,
			radialThickness,
			faceHeight,
		);
	}

	dispose() {
		this.disposed = true;
		this.held = false;
		this.pointerId = null;
		this.mesh.geometry.dispose();
		this.material.dispose();
	}
}
