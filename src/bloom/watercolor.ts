import { h, onFrames, reducedMotion, scaleOf } from './ui';

// The welcome screen's colour, `watercolorBloom` in the app's MetaballOutline.metal: washes laid down round the edges of
// the paper in two or three pigments each, which drift, fade, and open again elsewhere.

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';
const FRAG = /* glsl */ `
precision highp float;
uniform vec2 uSize;
uniform float uTime;
uniform float uScale;

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
	float value = 0.0;
	float amplitude = 0.5;
	for (int octave = 0; octave < 4; octave++) {
		value += amplitude * noise(p);
		p = p * 2.03 + 17.0;
		amplitude *= 0.5;
	}
	return value;
}
vec3 pigmentAt(float i) {
	if (i < 1.0) return vec3(0.96, 0.47, 0.67);
	if (i < 2.0) return vec3(0.42, 0.69, 0.97);
	if (i < 3.0) return vec3(0.40, 0.85, 0.65);
	if (i < 4.0) return vec3(1.00, 0.64, 0.44);
	if (i < 5.0) return vec3(1.00, 0.86, 0.42);
	return vec3(0.68, 0.54, 0.95);
}
vec2 anchorAt(float i) {
	if (i < 1.0) return vec2(0.08, 0.10);
	if (i < 2.0) return vec2(0.92, 0.18);
	if (i < 3.0) return vec2(0.02, 0.42);
	if (i < 4.0) return vec2(0.98, 0.55);
	if (i < 5.0) return vec2(0.10, 0.90);
	if (i < 6.0) return vec2(0.90, 0.92);
	if (i < 7.0) return vec2(0.50, -0.02);
	return vec2(0.55, 1.02);
}

void main() {
	vec2 position = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
	float shortSide = min(uSize.x, uSize.y);
	vec2 point = position / shortSide;
	vec3 result = vec3(0.992, 0.980, 0.961);
	float tooth = hash2(floor(position * uScale));
	float paper = fbm(position / 9.0);

	for (int index = 0; index < 6; index++) {
		float t = uTime + float(index) * 17.0 / 6.0 + 4.0;
		float cycle = floor(t / 17.0);
		float life = fract(t / 17.0);
		float seed = float(index) * 13.37 + cycle * 7.13;
		vec2 center = anchorAt(hash1(seed) * 8.0) * uSize / shortSide
			+ (vec2(hash1(seed + 1.0), hash1(seed + 2.0)) - 0.5) * 0.3
			+ (vec2(hash1(seed + 3.0), hash1(seed + 4.0)) - 0.5) * 0.08 * life;
		float reach = 0.5 + 0.32 * hash1(seed + 5.0);
		float radius = reach * (0.62 + 0.38 * (1.0 - (1.0 - life) * (1.0 - life)));
		float strength = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.5, 0.95, life));
		vec2 offset = point - center;
		float dist = length(offset) / radius;
		if (dist > 1.4 || strength <= 0.0) continue;

		// Crisp with a pooled rim in some places, feathered out in others.
		vec2 unit = offset / radius;
		float edge = fbm(unit * 1.8 + seed + uTime * 0.02);
		dist *= 1.0 + 0.36 * (edge - 0.5);
		float hardness = smoothstep(0.35, 0.7, fbm(unit * 1.1 + seed * 2.3 + 40.0));
		float softEdge = mix(0.42, 0.035, hardness);
		float body = 1.0 - smoothstep(1.0 - softEdge, 1.0, dist);
		float fromRim = (dist - (1.0 - softEdge * 0.5)) / 0.05;
		float rim = exp(-fromRim * fromRim) * hardness;
		float mottle = 0.82 + 0.36 * fbm(offset * 6.0 + seed * 3.1);
		float density = strength * (0.44 * body * mottle + 0.3 * rim);
		density *= 0.62 + 0.5 * paper + 0.36 * (tooth - 0.5);
		density += strength * body * step(0.86, tooth) * 0.07;
		density = max(density, 0.0);

		vec3 first = pigmentAt(hash1(seed + 6.0) * 6.0);
		vec3 second = pigmentAt(hash1(seed + 7.0) * 6.0);
		vec3 third = hash1(seed + 8.0) > 0.5 ? pigmentAt(hash1(seed + 9.0) * 6.0) : second;
		float angle = hash1(seed + 10.0) * 6.2832;
		float along = clamp(dot(unit, vec2(cos(angle), sin(angle))) * 0.5 + 0.5 + 0.12 * (edge - 0.5), 0.0, 1.0);
		vec3 pigment = along < 0.5
			? mix(first, second, smoothstep(0.0, 0.5, along))
			: mix(second, third, smoothstep(0.5, 1.0, along));
		result *= 1.0 - density * (1.0 - pigment);
	}
	result *= 1.0 - 0.022 * (paper - 0.5) - 0.012 * (tooth - 0.5);
	gl_FragColor = vec4(result, 1.0);
}
`;

const WIDTH = 393;
const HEIGHT = 852;

export function createWatercolor() {
	const canvas = h('canvas', { className: 'bl-watercolor', attrs: { 'aria-hidden': 'true' } });
	const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
	// Without WebGL the welcome screen is on plain paper.
	if (!gl) return canvas;

	const program = gl.createProgram();
	for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.bindAttribLocation(program, 0, 'p');
	gl.linkProgram(program);
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	const uniform = (name: string) => gl.getUniformLocation(program, name);
	const [size, time, scale] = [uniform('uSize'), uniform('uTime'), uniform('uScale')];

	let started = 0;
	onFrames(canvas, 30, (now) => {
		started ||= now;
		// The wash is soft, so it's painted at 2x at most.
		const pixels = Math.min(2, Math.max(1, devicePixelRatio * scaleOf(canvas)));
		const width = Math.round(WIDTH * pixels);
		if (canvas.width !== width) {
			canvas.width = width;
			canvas.height = Math.round(HEIGHT * pixels);
			gl.viewport(0, 0, canvas.width, canvas.height);
		}
		gl.uniform2f(size, WIDTH, HEIGHT);
		gl.uniform1f(scale, pixels);
		// Held still, it shows a moment with several washes open.
		gl.uniform1f(time, reducedMotion() ? 7 : now - started);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	});
	return canvas;
}
