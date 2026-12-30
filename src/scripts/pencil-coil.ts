import * as THREE from 'three';
import pencilPathsUrl from '../assets/ghost-pencil-paths.png?url';

/** The darkest the lines get, and how far toward the page the lightest go. */
const LINE_GREY = 0x5e / 255;
const LIGHTEST = 0.72;
/** The line down the coil's axis: strokes this long, in world units, and how far it runs on past either end, by its height. */
const AXIS_STROKE = [1.2, 2.4] as const;
const AXIS_OVERHANG = 0.14;
const LINE_INK = new THREE.Vector3(LINE_GREY, LINE_GREY, LINE_GREY);
/** The lines traced from the artwork, by the width of the strokes: how far they stray, and how far apart two can be told. */
const TRACE_STRAY = 2.2;
const TRACE_REACH = 1.0;
/** The lines along the coil's corners are pencil strokes laid end to end, each this many radians of it long. */
const CORNER_STROKE = [0.25, 0.5] as const;
/** The texture's near-straight paths, which join up into one line. */
const STRAIGHT_PATHS = [0, 1, 8] as const;
const STEPS = 24;
const CROSS_STEPS = 6;

const { randFloat, randInt } = THREE.MathUtils;

/** Smooth noise, 0 to 1, for how hard the pencil presses. */
const PRESS_GLSL = /* glsl */ `
	float pressHash(vec2 p) {
		return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
	}
	float pressAt(vec2 p) {
		vec2 i = floor(p), f = fract(p);
		f = f * f * (3.0 - 2.0 * f);
		return mix(
			mix(pressHash(i), pressHash(i + vec2(1.0, 0.0)), f.x),
			mix(pressHash(i + vec2(0.0, 1.0)), pressHash(i + vec2(1.0, 1.0)), f.x),
			f.y
		);
	}
`;

/** The strokes' shared GLSL: a point on the coil, the pencil's wobble, and a line of even width through them. */
const STROKE_GLSL = /* glsl */ `
	uniform sampler2D uPaths, uCorners;
	uniform vec2 uViewport;
	uniform float uRings, uFrame, uLineWidth, uReach;
	varying float vLight;
	${PRESS_GLSL}

	vec3 corner(float ring, float index) {
		float at = clamp(ring, 0.0, uRings - 1.0);
		int from = int(floor(at));
		int to = min(from + 1, int(uRings) - 1);
		int row = int(mod(index + 0.5, 4.0));
		return mix(texelFetch(uCorners, ivec2(from, row), 0).xyz, texelFetch(uCorners, ivec2(to, row), 0).xyz, fract(at));
	}

	// Each row of the texture is one pencil path, as how far it strays from straight.
	float pathAt(float u, float row) {
		return texture2D(uPaths, vec2((0.5 + 47.0 * u) / 48.0, (0.5 + row) / 10.0)).r;
	}

	// With its two ends on the line, where the strokes either side meet it.
	float bendAt(float u, float row) {
		return pathAt(u, row) - mix(pathAt(0.0, row), pathAt(1.0, row), u);
	}

	vec4 project(vec3 p) {
		vec4 view = modelViewMatrix * vec4(p, 1.0);
		// A little nearer, so that where a stroke strays round a corner the face there doesn't cut it.
		view.xyz *= 1.0 - 0.2 / length(view.xyz);
		return projectionMatrix * view;
	}

	// press: 0-1, how lightly it is drawn; lighter still on the far side of the coil.
	void drawStroke(vec4 center, vec4 neighbor, float way, float press) {
		float far = clamp(0.5 + 0.5 * (center.w + modelViewMatrix[3].z) / uReach, 0.0, 1.0);
		vLight = ${LIGHTEST.toFixed(2)} * clamp(0.65 * smoothstep(0.15, 0.85, press) + 0.45 * far, 0.0, 1.0);
		vec2 delta = (neighbor.xy * center.w - center.xy * neighbor.w) * uViewport * way;
		vec2 normal = vec2(-delta.y, delta.x) / max(length(delta), 0.000001);
		center.xy += normal * position.y * uLineWidth * center.w / uViewport;
		gl_Position = center;
	}
`;

/** A strip from u = 0 to 1, for a stroke to be bent from. */
const strip = (steps: number) => {
	const geometry = new THREE.InstancedBufferGeometry();
	const points: number[] = [];
	const index: number[] = [];
	for (let i = 0; i <= steps; i++) {
		points.push(i / steps, -1, 0, i / steps, 1, 0);
		const n = i * 2;
		if (i > 0) index.push(n - 2, n - 1, n, n, n - 1, n + 1);
	}
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
	geometry.setIndex(index);
	return geometry;
};

/**
 * The coil as a pencil drawing, grey on the page: what it turns into beside the All Projects list. Its edges are strokes
 * along the pencil paths of Figma 170:2854; what is on it is traced from the coil itself, wavering along the same paths.
 */
export class PencilCoil {
	readonly group = new THREE.Group();
	private readonly uniforms;
	private readonly disposables: { dispose(): void }[] = [];
	private readonly fullscreen = new THREE.Scene();
	private readonly flatCamera = new THREE.Camera();
	private readonly quad: THREE.Mesh;
	private readonly overlay: THREE.ShaderMaterial;
	private readonly tracing: THREE.ShaderMaterial;
	/** The coil in full, and without its edges, as last drawn. */
	private full: THREE.FramebufferTexture | null = null;
	private detail: THREE.FramebufferTexture | null = null;

	/**
	 * `spans`: the stretches of the coil between the steps in and out of its sections, each as the four corners of its
	 * cross-section all the way along.
	 */
	constructor(spans: readonly THREE.Vector3[][][], turns: number, onLoad: () => void) {
		const rings = spans.flat();
		const count = rings.length;
		const ringsPerRad = (count - 1) / (turns * 2 * Math.PI);
		const corners = new Float32Array(count * 4 * 4);
		rings.forEach((ring, i) => ring.forEach(({ x, y, z }, k) => corners.set([x, y, z, 1], (k * count + i) * 4)));
		const cornersMap = new THREE.DataTexture(corners, count, 4, THREE.RGBAFormat, THREE.FloatType);
		cornersMap.needsUpdate = true;
		const paths = new THREE.TextureLoader().load(pencilPathsUrl, onLoad);
		paths.flipY = false;
		paths.generateMipmaps = false;
		paths.minFilter = THREE.LinearFilter;
		this.uniforms = {
			uPaths: { value: paths },
			uCorners: { value: cornersMap },
			uRings: { value: count },
			uViewport: { value: new THREE.Vector2(1, 1) },
			uFrame: { value: 0 },
			uLineWidth: { value: 1 },
			uPage: { value: new THREE.Vector3(1, 1, 1) },
			uReach: { value: Math.max(...rings.flat().map(({ x, z }) => Math.hypot(x, z))) },
		};

		// Strokes along the coil's corners. Each: the ring it starts at, its length in rings, its corner; then its path and a seed.
		const along: number[] = [];
		const looks: number[] = [];
		// Strokes across it: the ring and corner at either end, whether it only shows where the face turns out of sight round
		// the bend, and a seed.
		const across: number[] = [];
		const looksAcross: number[] = [];
		const cross = (ringA: number, a: number, ringB: number, b: number, atBend = false) => {
			across.push(ringA, a, ringB, b);
			looksAcross.push(atBend ? 1 : 0, Math.random());
		};
		let first = 0;
		for (const span of spans) {
			const last = first + span.length - 1;
			for (let k = 0; k < 4; k++) {
				for (let at = first; at < last; ) {
					const length = randFloat(...CORNER_STROKE) * ringsPerRad;
					// A hair over, so the joins never gap.
					along.push(at, Math.min(length * 1.02, last - at), k);
					looks.push(randInt(0, 2), Math.random());
					at += length;
				}
				for (let i = first + 1; i < last; i++) cross(i, k, i, k + 1, true);
				if (first === 0) cross(0, k, 0, k + 1);
				if (last === count - 1) {
					cross(last, k, last, k + 1);
					continue;
				}
				// Where the next stretch steps in or out, round the step.
				const steps = (corner: number) => rings[last][corner % 4].distanceTo(rings[last + 1][corner % 4]) > 0.01;
				if (steps(k)) cross(last, k, last + 1, k);
				if (steps(k) && steps(k + 1)) {
					cross(last, k, last, k + 1);
					cross(last + 1, k, last + 1, k + 1);
				}
			}
			first = last + 1;
		}
		const alongGeometry = strip(STEPS);
		alongGeometry.setAttribute('aSpan', new THREE.InstancedBufferAttribute(new Float32Array(along), 3));
		alongGeometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(looks), 2));
		alongGeometry.instanceCount = along.length / 3;
		this.add(alongGeometry, /* glsl */ `
			attribute vec3 aSpan;
			attribute vec2 aLook;
			${STROKE_GLSL}
			vec4 strokeAt(float u, float row) {
				float ring = aSpan.x + u * aSpan.y;
				vec3 a = corner(ring, aSpan.z);
				vec3 b = corner(ring, aSpan.z + 1.0);
				float lengthWorld = distance(corner(aSpan.x, aSpan.z), corner(aSpan.x + aSpan.y, aSpan.z));
				return project(a + normalize(b - a) * bendAt(u, row) * 0.16 * lengthWorld);
			}
			void main() {
				float k = mod(aLook.x + floor(3.0 * fract((uFrame + aLook.y * 7.0) * 0.618034)), 3.0);
				float row = k < 0.5 ? ${STRAIGHT_PATHS[0].toFixed(1)} : k < 1.5 ? ${STRAIGHT_PATHS[1].toFixed(1)} : ${STRAIGHT_PATHS[2].toFixed(1)};
				float du = position.x > 0.99 ? -0.01 : 0.01;
				drawStroke(strokeAt(position.x, row), strokeAt(position.x + du, row), sign(du), pressAt(vec2((aSpan.x + position.x * aSpan.y) / ${(0.3 * ringsPerRad).toFixed(2)}, aSpan.z * 17.0)));
			}
		`);
		const acrossGeometry = strip(CROSS_STEPS);
		acrossGeometry.setAttribute('aEnds', new THREE.InstancedBufferAttribute(new Float32Array(across), 4));
		acrossGeometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(looksAcross), 2));
		acrossGeometry.instanceCount = across.length / 4;
		this.add(acrossGeometry, /* glsl */ `
			attribute vec4 aEnds;
			attribute vec2 aLook;
			${STROKE_GLSL}
			vec2 onScreen(float ring, float index) {
				vec4 p = projectionMatrix * modelViewMatrix * vec4(corner(ring, index), 1.0);
				return p.xy / p.w;
			}
			// Which way round the piece of face from this ring to the next is on screen: toward the camera or away.
			float facing(float ring) {
				vec2 a = onScreen(ring, aEnds.y);
				vec2 u = onScreen(ring, aEnds.y + 1.0) - a;
				vec2 v = onScreen(ring + 1.0, aEnds.y) - a;
				return u.x * v.y - u.y * v.x;
			}
			vec4 strokeAt(float u, float row) {
				vec3 a = corner(aEnds.x, aEnds.y);
				vec3 b = corner(aEnds.z, aEnds.w);
				vec3 along = normalize(corner(min(aEnds.x + 1.0, uRings - 1.0), aEnds.y) - corner(max(aEnds.x - 1.0, 0.0), aEnds.y));
				return project(mix(a, b, u) + along * bendAt(u, row) * 0.16 * distance(a, b));
			}
			void main() {
				if (aLook.x > 0.5 && facing(aEnds.x - 1.0) * facing(aEnds.x) > 0.0) {
					gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
					return;
				}
				float row = mod(floor(aLook.y * 2.0) + uFrame, 2.0);
				float du = position.x > 0.99 ? -0.01 : 0.01;
				drawStroke(strokeAt(position.x, row), strokeAt(position.x + du, row), sign(du), aLook.y);
			}
		`);
		const heights = rings.flat().map(({ y }) => y);
		const overhang = (Math.max(...heights) - Math.min(...heights)) * AXIS_OVERHANG;
		const axisTop = Math.max(...heights) + overhang;
		const axisBottom = Math.min(...heights) - overhang;
		const axis: number[] = [];
		for (let y = axisTop; y > axisBottom; ) {
			const length = Math.min(randFloat(...AXIS_STROKE), y - axisBottom);
			axis.push(y, length, randInt(0, 2));
			y -= length;
		}
		const axisGeometry = strip(STEPS);
		axisGeometry.setAttribute('aAxis', new THREE.InstancedBufferAttribute(new Float32Array(axis), 3));
		axisGeometry.instanceCount = axis.length / 3;
		this.add(axisGeometry, /* glsl */ `
			attribute vec3 aAxis;
			${STROKE_GLSL}
			vec4 strokeAt(float u, float row) {
				float bend = bendAt(u, row) * 0.16 * aAxis.y;
				return project(vec3(bend * 0.7, aAxis.x - u * aAxis.y, bend * 0.7));
			}
			void main() {
				float k = mod(aAxis.z + mod(uFrame, 3.0), 3.0);
				float row = k < 0.5 ? ${STRAIGHT_PATHS[0].toFixed(1)} : k < 1.5 ? ${STRAIGHT_PATHS[1].toFixed(1)} : ${STRAIGHT_PATHS[2].toFixed(1)};
				float du = position.x > 0.99 ? -0.01 : 0.01;
				drawStroke(strokeAt(position.x, row), strokeAt(position.x + du, row), sign(du), pressAt(vec2((aAxis.x - position.x * aAxis.y) / 1.3, 91.0)));
			}
		`);
		this.group.visible = false;

		const flat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({
			vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy + 0.5; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
			fragmentShader,
			uniforms,
			transparent: true,
			depthTest: false,
			depthWrite: false,
		});
		this.overlay = flat(
			'uniform sampler2D uMap; uniform float uOpacity; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uMap, vUv).rgb, uOpacity); }',
			{ uMap: { value: null }, uOpacity: { value: 1 } },
		);
		// A line wherever the coil's artwork is lighter or darker than what is around it.
		this.tracing = flat(/* glsl */ `
			uniform sampler2D uMap, uPaths;
			uniform vec2 uViewport;
			uniform vec3 uPage, uInk;
			uniform float uFrame, uLineWidth;
			varying vec2 vUv;
			${PRESS_GLSL}

			// How far a line running this way strays, -0.5 to 0.5, there and back along a pencil path.
			float stray(float at, float row) {
				float u = abs(fract(at) * 2.0 - 1.0);
				return texture2D(uPaths, vec2((0.5 + 47.0 * u) / 48.0, (0.5 + mod(row, 10.0)) / 10.0)).r - 0.5;
			}
			float light(vec2 px) {
				return dot(texture2D(uMap, px / uViewport).rgb, vec3(0.299, 0.587, 0.114));
			}
			void main() {
				vec2 px = vUv * uViewport;
				px += ${TRACE_STRAY.toFixed(2)} * uLineWidth * vec2(
					stray(px.y / 46.0 + uFrame * 0.37, uFrame * 3.0),
					stray(px.x / 46.0 + uFrame * 0.61, uFrame * 7.0 + 4.0)
				);
				float reach = ${TRACE_REACH.toFixed(2)} * uLineWidth;
				float around = 0.0;
				for (int i = 0; i < 8; i++) {
					float turn = float(i) * 0.785398;
					around += light(px + reach * vec2(cos(turn), sin(turn))) / 8.0;
				}
				float line = smoothstep(0.06, 0.34, abs(light(px) - around));
				float lightness = ${LIGHTEST.toFixed(2)} * (0.25 + 0.75 * smoothstep(0.15, 0.85, pressAt(px / (24.0 * uLineWidth))));
				gl_FragColor = vec4(mix(uPage, uInk, line * (1.0 - lightness)), 1.0);
			}
		`, { ...this.uniforms, uMap: { value: null }, uInk: { value: LINE_INK } });
		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.overlay);
		this.quad.frustumCulled = false;
		this.fullscreen.add(this.quad);
		this.disposables.push(paths, cornersMap, this.quad.geometry, this.overlay, this.tracing);
	}

	/** Each new `frame` draws every line afresh. */
	set(lineWidth: number, frame: number, width: number, height: number, page: THREE.Color) {
		this.uniforms.uLineWidth.value = lineWidth;
		this.uniforms.uFrame.value = frame;
		this.uniforms.uViewport.value.set(width, height);
		const { r, g, b } = page.clone().convertLinearToSRGB();
		this.uniforms.uPage.value.set(r, g, b);
	}

	/** Draws the scene as a drawing, or `mix` (0-1) of the way there. `untraced` are the things in it that aren't traced. */
	render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, untraced: readonly THREE.Object3D[], mix: number) {
		if (mix < 1) {
			renderer.render(scene, camera);
			this.full = this.copy(renderer, this.full);
		}
		const shown = untraced.filter(({ visible }) => visible);
		for (const object of shown) object.visible = false;
		renderer.render(scene, camera);
		for (const object of shown) object.visible = true;
		this.detail = this.copy(renderer, this.detail);
		// Over that, keeping its depth, so the coil still hides the strokes behind it.
		const { autoClear } = renderer;
		renderer.autoClear = false;
		this.tracing.uniforms.uMap.value = this.detail;
		this.quad.material = this.tracing;
		renderer.render(this.fullscreen, this.flatCamera);
		this.group.visible = true;
		renderer.render(this.group, camera);
		this.group.visible = false;
		if (mix < 1) {
			this.overlay.uniforms.uMap.value = this.full;
			this.overlay.uniforms.uOpacity.value = 1 - mix;
			this.quad.material = this.overlay;
			renderer.render(this.fullscreen, this.flatCamera);
		}
		renderer.autoClear = autoClear;
	}

	private copy(renderer: THREE.WebGLRenderer, into: THREE.FramebufferTexture | null) {
		const { width, height } = renderer.domElement;
		if (into?.image.width !== width || into.image.height !== height) {
			into?.dispose();
			into = new THREE.FramebufferTexture(width, height);
			into.minFilter = into.magFilter = THREE.LinearFilter;
		}
		renderer.copyFramebufferToTexture(into);
		return into;
	}

	private add(geometry: THREE.BufferGeometry, vertexShader: string) {
		const material = new THREE.ShaderMaterial({
			side: THREE.DoubleSide,
			vertexShader,
			fragmentShader: 'uniform vec3 uInk, uPage; varying float vLight; void main() { gl_FragColor = vec4(mix(uInk, uPage, vLight), 1.0); }',
			uniforms: { ...this.uniforms, uInk: { value: LINE_INK } },
			depthWrite: false,
		});
		const mesh = new THREE.Mesh(geometry, material);
		mesh.frustumCulled = false;
		this.group.add(mesh);
		this.disposables.push(geometry, material);
	}

	dispose() {
		for (const item of this.disposables) item.dispose();
		this.full?.dispose();
		this.detail?.dispose();
	}
}
