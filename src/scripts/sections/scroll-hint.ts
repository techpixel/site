import * as THREE from 'three';
import {
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from '../ribbon-content';

// Figma 17:683 ("Hint"): 668x60 white bar with 4px black border directly under the wordmark badge
const HINT = {
	left: 0,
	// Top 4px border overlaps the bottom 4px of the black ribbon so there's zero seam
	top: RIBBON_HEIGHT_PX - 4,
	width: 668,
	height: 60,
	borderWidth: 4,
	scale: 2,
	delayMs: 120,
	dropDurationMs: 520,
	confirmSlideMs: 420,
	confirmHoldMs: 320,
	retractMs: 380,
	gestureCycleMs: 2200,
	fontFamily: 'Allo',
	fontUrl: '/fonts/allo-medium.otf',
} as const;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRONT_FRAG_SHADER = /* glsl */ `
uniform sampler2D uHintMap;
uniform vec2 uSize;
uniform float uDrop;
uniform float uConfirmSlide;
uniform float uGestureT;
uniform float uGestureAlpha;
uniform vec3 uDotColor;
varying vec2 vUv;

float circleMask(vec2 p, vec2 center, float r) {
	float d = length(p - center);
	float aa = max(fwidth(d) * 0.9, 0.35);
	return 1.0 - smoothstep(r - aa, r + aa, d);
}

void main() {
	if (uDrop <= 0.001) discard;

	// Slide out from behind the bottom edge of the ribbon (vUv.y = 1 is top edge)
	float srcV = vUv.y - (1.0 - uDrop);
	if (srcV < 0.0) discard;

	// The black check panel sits immediately left of the white prompt in the texture.
	float promptX = vUv.x - uConfirmSlide;
	vec4 base = texture2D(uHintMap, vec2((1.0 + promptX) * 0.5, srcV));
	vec2 px = vec2(promptX * uSize.x, (1.0 - srcV) * uSize.y);

	// Subtle animated peach dots (#F8BDAF): two fingers swipe up on trackpad, wheel dot rolls down on mouse
	float fingerDy = -5.5 * uGestureT;
	float wheelDy = 5.0 * uGestureT;

	float f1 = circleMask(px, vec2(32.5, 36.5 + fingerDy), 3.5);
	float f2 = circleMask(px, vec2(41.5, 33.5 + fingerDy), 3.5);
	float w1 = circleMask(px, vec2(84.0, 18.0 + wheelDy), 2.0);
	float dotMask = clamp(max(max(f1, f2), w1), 0.0, 1.0) * uGestureAlpha;

	vec3 rgb = mix(base.rgb, uDotColor, dotMask);
	gl_FragColor = vec4(rgb, 1.0);
}
`;

const BACK_FRAG_SHADER = /* glsl */ `
uniform vec2 uSize;
uniform float uDrop;
uniform float uConfirmSlide;
uniform float uBorder;
varying vec2 vUv;

void main() {
	if (uDrop <= 0.001) discard;
	float srcV = vUv.y - (1.0 - uDrop);
	if (srcV < 0.0) discard;

	vec2 px = vec2((vUv.x - uConfirmSlide) * uSize.x, (1.0 - srcV) * uSize.y);
	bool isBorder =
		px.x < uBorder ||
		px.x > uSize.x - uBorder ||
		px.y < uBorder ||
		px.y > uSize.y - uBorder;
	gl_FragColor = vec4(isBorder ? vec3(0.0) : vec3(1.0), 1.0);
}
`;

function drawRoundedRectPath(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	ctx.beginPath();
	if (typeof ctx.roundRect === 'function') {
		ctx.roundRect(x, y, w, h, r);
	} else {
		ctx.moveTo(x + r, y);
		ctx.lineTo(x + w - r, y);
		ctx.quadraticCurveTo(x + w, y, x + w, y + r);
		ctx.lineTo(x + w, y + h - r);
		ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
		ctx.lineTo(x + r, y + h);
		ctx.quadraticCurveTo(x, y + h, x, y + h - r);
		ctx.lineTo(x, y + r);
		ctx.quadraticCurveTo(x, y, x + r, y);
		ctx.closePath();
	}
}

function buildHintGeometry(
	sampler: OutwardSurfaceSampler,
	radialThickness: number,
	faceHeight: number,
	surfaceOffsetDelta: number,
	flipWinding: boolean,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = HINT.left * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(HINT.left + HINT.width) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = span / (HINT.width * worldPerPx);
	const subdivisions = 64;

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const halfB = faceHeight * 0.5;
		const surfaceOffset = halfA + surfaceOffsetDelta;

		const yTop = halfB - (HINT.top / RIBBON_HEIGHT_PX) * faceHeight;
		const yBot =
			halfB - ((HINT.top + HINT.height) / RIBBON_HEIGHT_PX) * faceHeight;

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

export class ScrollHintOverlay {
	readonly group = new THREE.Group();
	readonly frontMesh: THREE.Mesh;
	private readonly backMesh: THREE.Mesh;
	private readonly canvas: HTMLCanvasElement;
	private readonly ctx: CanvasRenderingContext2D | null;
	private readonly texture: THREE.CanvasTexture;
	private readonly frontMaterial: THREE.ShaderMaterial;
	private readonly backMaterial: THREE.ShaderMaterial;
	private readonly reducedMotion: boolean;
	private readonly onUpdate?: () => void;
	private fontReady = false;
	private started = false;
	private dropped = false;
	private scrolled = false;
	private confirmStart: number | null = null;
	private readonly confirmSlide = { value: 0 };
	private disposed = false;
	private elapsedMs = 0;
	private lastNow = -Infinity;
	private gestureMs = 0;

	constructor(
		renderer: THREE.WebGLRenderer,
		initialSampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		this.reducedMotion =
			typeof matchMedia === 'function' &&
			matchMedia('(prefers-reduced-motion: reduce)').matches;

		this.canvas = document.createElement('canvas');
		this.canvas.width = Math.round(2 * HINT.width * HINT.scale);
		this.canvas.height = Math.round(HINT.height * HINT.scale);
		this.ctx = this.canvas.getContext('2d');

		this.texture = new THREE.CanvasTexture(this.canvas);
		this.texture.anisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);
		this.texture.minFilter = THREE.LinearMipmapLinearFilter;
		this.texture.magFilter = THREE.LinearFilter;
		this.texture.wrapS = THREE.ClampToEdgeWrapping;
		this.texture.wrapT = THREE.ClampToEdgeWrapping;

		const initDrop = this.reducedMotion ? 1 : 0;
		if (this.reducedMotion) {
			this.started = true;
			this.dropped = true;
		}

		this.frontMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: FRONT_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: {
				uHintMap: { value: this.texture },
				uSize: { value: new THREE.Vector2(HINT.width, HINT.height) },
				uDrop: { value: initDrop },
				uConfirmSlide: this.confirmSlide,
				uGestureT: { value: 0 },
				uGestureAlpha: { value: 1 },
				uDotColor: {
					value: new THREE.Vector3(0xf8 / 255, 0xbd / 255, 0xaf / 255),
				},
			},
		});

		this.backMaterial = new THREE.ShaderMaterial({
			vertexShader: VERT_SHADER,
			fragmentShader: BACK_FRAG_SHADER,
			transparent: true,
			depthWrite: true,
			uniforms: {
				uSize: { value: new THREE.Vector2(HINT.width, HINT.height) },
				uDrop: { value: initDrop },
				uConfirmSlide: this.confirmSlide,
				uBorder: { value: HINT.borderWidth },
			},
		});

		const frontGeo = buildHintGeometry(
			initialSampler,
			radialThickness,
			faceHeight,
			0.0014,
			false,
		);
		const backGeo = buildHintGeometry(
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

		this.paintHint();
		void this.loadFont();
	}

	private async loadFont() {
		try {
			if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
				const face = new FontFace(HINT.fontFamily, `url(${HINT.fontUrl})`, {
					weight: '500',
					style: 'normal',
				});
				const loaded = await face.load();
				document.fonts.add(loaded);
				if (this.disposed) return;
				this.fontReady = true;
				this.paintHint();
				this.onUpdate?.();
			}
		} catch {
			// Fallback font already drawn
		}
	}

	private paintHint() {
		const ctx = this.ctx;
		if (!ctx) return;

		ctx.save();
		ctx.scale(HINT.scale, HINT.scale);

		// Figma 31:2959, a white check centered on a black 668 × 60 panel.
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, HINT.width, HINT.height);
		ctx.strokeStyle = '#fff';
		ctx.lineWidth = 4;
		ctx.beginPath();
		ctx.moveTo(321.4, 30.1);
		ctx.lineTo(329.9, 38.6);
		ctx.lineTo(346.1, 22.4);
		ctx.stroke();

		ctx.translate(HINT.width, 0);
		// White background + 4px solid black border (Figma 17:683)
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, HINT.width, HINT.height);

		const b = HINT.borderWidth;
		ctx.strokeStyle = '#000000';
		ctx.lineWidth = b;
		ctx.strokeRect(b * 0.5, b * 0.5, HINT.width - b, HINT.height - b);

		// Trackpad icon (Figma 17:702 at x=15, y=12, w=45, h=35)
		ctx.strokeStyle = '#000000';
		ctx.lineWidth = 1;
		drawRoundedRectPath(ctx, 15.5, 12.5, 44, 34, 3.5);
		ctx.stroke();

		ctx.beginPath();
		ctx.moveTo(15.88, 23.5);
		ctx.lineTo(59.12, 23.5);
		ctx.moveTo(37.06, 23.5);
		ctx.lineTo(37.06, 13);
		ctx.stroke();

		// Mouse icon (Figma 17:734 + 17:736 + 17:735 at x=71, y=12, w=26, h=35)
		ctx.fillStyle = '#ffffff';
		drawRoundedRectPath(ctx, 71.5, 12.5, 25, 34, 9.5);
		ctx.fill();
		ctx.stroke();

		ctx.beginPath();
		ctx.moveTo(84, 13);
		ctx.lineTo(84, 27.5);
		ctx.moveTo(71.5, 27.5);
		ctx.lineTo(96.5, 27.5);
		ctx.stroke();

		// Scroll wheel pill (Figma 17:735 at x=81, y=15, w=6, h=11)
		ctx.fillStyle = '#ffffff';
		drawRoundedRectPath(ctx, 81.5, 15.5, 5, 10, 2.5);
		ctx.fill();
		ctx.stroke();

		// "Scroll →" text (Figma 17:738 at x=112, y=16, 24px Allo Medium)
		ctx.fillStyle = '#000000';
		ctx.font = this.fontReady
			? `500 24px "${HINT.fontFamily}", -apple-system, BlinkMacSystemFont, sans-serif`
			: '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
		ctx.textBaseline = 'middle';
		ctx.textAlign = 'left';
		ctx.fillText('Scroll →', 112, 31);

		ctx.restore();
		this.texture.needsUpdate = true;
	}

	start(now = performance.now()) {
		if (this.started || this.disposed) return;
		this.started = true;
		this.elapsedMs = 0;
		this.lastNow = now;
		this.onUpdate?.();
	}

	acknowledgeScroll(now: number) {
		if (this.scrolled || this.disposed) return;
		this.scrolled = true;
		this.start(now);
		this.onUpdate?.();
	}

	needsAnimation(visible: boolean): boolean {
		if (this.disposed || !this.started || !this.group.visible) return false;
		if (!this.dropped || this.scrolled) return true;
		return visible && !this.reducedMotion;
	}

	update(now: number, visible = true): boolean {
		if (this.disposed || !this.started || !this.group.visible) return false;

		if (!this.scrolled && (this.reducedMotion || (!visible && this.dropped))) {
			this.lastNow = -Infinity;
			return false;
		}

		const dt =
			this.lastNow >= 0 ? Math.min(Math.max(0, now - this.lastNow), 33) : 0;
		this.lastNow = now;

		let dirty = false;

		// 1. Drop down from behind the bottom edge of the wordmark card
		if (!this.dropped) {
			this.elapsedMs += dt;
			if (this.elapsedMs >= HINT.delayMs) {
				const p = THREE.MathUtils.clamp(
					(this.elapsedMs - HINT.delayMs) / HINT.dropDurationMs,
					0,
					1,
				);
				// Crisp cubic ease-out drop
				const drop = 1 - (1 - p) ** 3;
				this.frontMaterial.uniforms.uDrop.value = drop;
				this.backMaterial.uniforms.uDrop.value = drop;
				dirty = true;
				if (p >= 1) {
					this.dropped = true;
				}
			}
		}

		if (this.scrolled && this.dropped) {
			this.confirmStart ??= now;
			const elapsed = now - this.confirmStart;
			const slideMs = this.reducedMotion ? 0 : HINT.confirmSlideMs;
			this.confirmSlide.value = this.reducedMotion ? 1 : THREE.MathUtils.smootherstep(elapsed, 0, slideMs);
			const retractTime = elapsed - slideMs - HINT.confirmHoldMs;
			const drop = this.reducedMotion
				? Number(retractTime < 0)
				: 1 - THREE.MathUtils.smootherstep(retractTime, 0, HINT.retractMs);
			this.frontMaterial.uniforms.uDrop.value = drop;
			this.backMaterial.uniforms.uDrop.value = drop;
			this.group.visible = drop > 0;
			return true;
		}

		// 2. Gentle looping scroll gesture on the peach trackpad fingers & mouse wheel dot
		if (this.dropped && visible) {
			this.gestureMs = (this.gestureMs + dt) % HINT.gestureCycleMs;
			const phase = this.gestureMs / HINT.gestureCycleMs;
			// 0..0.55: smooth ease-in-out glide; 0.55..0.75: hold; 0.75..0.90: fade out; 0.90..1.0: fade in at start
			let t = 0;
			let alpha = 1;
			if (phase < 0.55) {
				const u = phase / 0.55;
				t = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 * 0.5;
			} else if (phase < 0.75) {
				t = 1;
			} else if (phase < 0.88) {
				t = 1;
				alpha = 1 - (phase - 0.75) / 0.13;
			} else {
				t = 0;
				alpha = (phase - 0.88) / 0.12;
			}
			this.frontMaterial.uniforms.uGestureT.value = t;
			this.frontMaterial.uniforms.uGestureAlpha.value = alpha;
			dirty = true;
		}

		return dirty;
	}

	dispose() {
		this.disposed = true;
		this.frontMesh.geometry.dispose();
		this.backMesh.geometry.dispose();
		this.frontMaterial.dispose();
		this.backMaterial.dispose();
		this.texture.dispose();
	}
}
