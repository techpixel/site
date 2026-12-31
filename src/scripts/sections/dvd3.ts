import * as THREE from 'three';
import gapUrl from '../../assets/dvd3-gap.png?url';
import tipUrl from '../../assets/dvd3-tip.png?url';
import { TRICOLOR_CHEVRON } from '../dot-matrix';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from '../horizons-mask';
import { PH5_SECTION_PX } from './ph5';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from '../ribbon-content';
import { WORDMARK_PALETTE } from './wordmark-wave';

// DVD3 (Figma 241:1853) fills the remaining arc after PH8.
export function dvd3SectionPx(sampler: OutwardSurfaceSampler, faceHeight: number) {
	const left = PH5_SECTION_PX.left + PH5_SECTION_PX.width;
	const end = sampler.totalOutwardLength * RIBBON_HEIGHT_PX / faceHeight;
	return { left, width: end - left };
}

export interface Dvd3ColorSource {
	uDrift: THREE.IUniform<number>;
	uPalette: THREE.IUniform<THREE.Vector3[]>;
}

const DRIFT_RATE = 2.40625 / 15;
const DRIFT_MULTIPLIER = { start: 1, end: 5 } as const;
const SHIFT_SECONDS = { start: 4.5, end: 3 } as const;

export function updateDvd3(
	dvd3: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>,
	elapsedSeconds: number,
	scrollProgress: number,
) {
	const { uDrift, uCycle, uScrollProgress } = dvd3.material.uniforms;
	// The chevron depth and speed follow the visible position and hold when scrolling stops.
	uScrollProgress.value = scrollProgress;
	const driftRate = DRIFT_RATE * THREE.MathUtils.lerp(DRIFT_MULTIPLIER.start, DRIFT_MULTIPLIER.end, scrollProgress);
	const shiftSeconds = THREE.MathUtils.lerp(SHIFT_SECONDS.start, SHIFT_SECONDS.end, scrollProgress);
	// Six single-arrow shifts realign the gradient and three colors.
	uDrift.value = (uDrift.value + elapsedSeconds * driftRate) % 9;
	uCycle.value = (uCycle.value + elapsedSeconds / shiftSeconds) % 6;
}

const STRIPE_MARGIN_PX = 12;
const STRIPE_HEIGHT_PX = RIBBON_HEIGHT_PX - 2 * STRIPE_MARGIN_PX;
const STRIPE_PITCH_PX = STRIPE_HEIGHT_PX / (8 + 10 / 16);
const STRIPE = {
	left: 16,
	top: STRIPE_MARGIN_PX,
	rightMargin: STRIPE_MARGIN_PX,
	height: STRIPE_HEIGHT_PX,
	rows: 9,
	pitch: STRIPE_PITCH_PX,
	barHeight: (STRIPE_PITCH_PX * 10) / 16,
	arrowPitch: 335,
	chevronHalfWidth: 54,
	depthStart: 76,
	depthEnd: 187,
	backsideDepth: 115,
} as const;

/**
 * Figma 244:1985 ("DVD3 Backside"): monochrome counterpart of DVD3, drawn in front coordinates
 * (caller mirrors horizontally onto the white backside strip).
 */
export function paintDvd3Backside(ctx: CanvasRenderingContext2D, width: number) {
	const stripeWidth = width - STRIPE.left - STRIPE.rightMargin;
	// 9 black horizontal stripes with soft white/grey chevron borders.
	for (let row = 0; row < STRIPE.rows; row++) {
		const y = STRIPE.top + row * STRIPE.pitch;
		const wing = Math.abs(row - 4) / 4;
		const setback = ((STRIPE.depthStart - STRIPE.backsideDepth * (1 - wing)) * STRIPE.pitch) / 20;

		ctx.save();
		ctx.beginPath();
		ctx.rect(STRIPE.left, y, stripeWidth, STRIPE.barHeight);
		ctx.clip();

		ctx.fillStyle = '#000000';
		ctx.fillRect(STRIPE.left, y, stripeWidth, STRIPE.barHeight);

		// Repeat the soft monochrome chevron borders along the stripe.
		const firstCenter = -setback + STRIPE.arrowPitch * 0.5;
		for (let k = -1; k <= Math.ceil(stripeWidth / STRIPE.arrowPitch) + 1; k++) {
			const cx = STRIPE.left + firstCenter + k * STRIPE.arrowPitch;
			// Leading (nose) border: crisper light grey/white; trailing border: softer mid-grey.
			for (const [offset, halfW, alpha] of [
				[-STRIPE.chevronHalfWidth, 22, 0.58],
				[STRIPE.chevronHalfWidth, 16, 0.84],
			] as const) {
				const bx = cx + offset;
				if (bx + halfW < STRIPE.left || bx - halfW > STRIPE.left + stripeWidth) continue;
				const grad = ctx.createLinearGradient(bx - halfW, 0, bx + halfW, 0);
				grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
				grad.addColorStop(0.5, `rgba(255, 255, 255, ${alpha})`);
				grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
				ctx.fillStyle = grad;
				ctx.fillRect(bx - halfW, y, halfW * 2, STRIPE.barHeight);
			}
		}

		ctx.restore();
	}
}

export function createDvd3(
	sampler: OutwardSurfaceSampler,
	thickness: number,
	height: number,
	masks: ProjectMaskUniforms,
	requestRender: () => void,
) {
	const { left, width } = dvd3SectionPx(sampler, height);
	const stripeWidth = width - STRIPE.left - STRIPE.rightMargin;
	const geometry = buildRibbonStripGeometry(sampler, left, width, thickness, height);
	const loader = new THREE.TextureLoader();
	const material = new THREE.ShaderMaterial({
		uniforms: {
			...masks,
			uDrift: { value: 0 },
			uCycle: { value: 0 },
			uScrollProgress: { value: 0 },
			// Vary the blend width and drift locally so the rows can't drift out of alignment.
			uGradients: { value: Array.from({ length: STRIPE.rows }, () => {
				const spread = THREE.MathUtils.randFloat(3, 6);
				const speed = THREE.MathUtils.randFloat(-0.01, 0.01);
				return new THREE.Vector2((1 - 4 / spread) / (6 * Math.PI), speed);
			}) },
			uPalette: { value: WORDMARK_PALETTE.map(c => c.bg) },
			uChevron: { value: TRICOLOR_CHEVRON.colors },
			uTip: { value: loader.load(tipUrl, requestRender) },
			uGap: { value: loader.load(gapUrl, requestRender) },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
			}
		`,
		fragmentShader: /* glsl */ `
			varying vec2 vUv;
			uniform float uDrift;
			uniform float uCycle;
			uniform float uScrollProgress;
			uniform vec2 uGradients[${STRIPE.rows}];
			uniform vec3 uPalette[3];
			uniform vec3 uChevron[3];
			uniform sampler2D uTip;
			uniform sampler2D uGap;
			${PROJECT_MOSAIC_MASKS_GLSL}

			// Figma 243:1874 is opaque. Recover the mask from the blue channel
			// of the #4F7995 shape on #1E1E1E before applying the moving palette.
			float tipFade(float depthPx, float scale, float y) {
				// The mask reaches the off color at column 91 of 107.
				float u = (91. - max(depthPx, 0.) / scale) / 107.;
				float blue = texture2D(uTip, vec2(u, y)).b;
				float mask = clamp((blue * 255. - 30.) / (149. - 30.), 0., 1.);
				return depthPx > 0. ? mix(1., mask, smoothstep(0., 0.05, u)) : 0.;
			}
			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
				gl_FragColor = vec4(0., 0., 0., 1.);
				vec2 px = vec2(vUv.x, 1. - vUv.y) * vec2(${width.toFixed(1)}, ${RIBBON_HEIGHT_PX.toFixed(1)});
				vec2 p = px - vec2(${STRIPE.left.toFixed(1)}, ${STRIPE.top.toFixed(1)});
				vec2 dP = max(fwidth(p), vec2(0.001));
				const float pitch = ${STRIPE.height.toFixed(1)} / (8. + 10. / 16.);
				const float halfStripe = pitch * 5. / 16.;
				float row = clamp(floor((p.y - halfStripe) / pitch + 0.5), 0., ${(STRIPE.rows - 1).toFixed(1)});

				float dy = p.y - row * pitch - halfStripe;
				float tipY = 0.5 - dy / (2. * halfStripe);
				// One horizontal offset per stripe keeps each bar straight as the chevron
				// deepens from Figma 244:1941 to 244:1962 (20 px row pitch).
				float wing = abs(row - 4.) / 4.;
				float depth = mix(${STRIPE.depthStart.toFixed(1)}, ${STRIPE.depthEnd.toFixed(1)}, uScrollProgress);
				float setback = (${STRIPE.depthStart.toFixed(1)} - depth * (1. - wing)) * pitch / 20.;
				const float halfWidth = ${(stripeWidth / 2).toFixed(1)};
				vec2 edge = vec2(abs(p.x - halfWidth) - halfWidth, abs(dy) - halfStripe);
				vec2 coverage = clamp(0.5 - edge / dP, 0., 1.);
				// Each row advances one arrow spacing, starting 80 ms after the preceding row.
				const float arrowPitch = ${STRIPE.arrowPitch.toFixed(1)};
				float phase = fract(uCycle);
				float shiftSeconds = mix(${SHIFT_SECONDS.start.toFixed(1)}, ${SHIFT_SECONDS.end.toFixed(1)}, uScrollProgress);
				float rowPhase = phase - (row - 4.) * (0.08 / shiftSeconds);
				float remaining = 1. - clamp((rowPhase - 0.4) / 0.2, 0., 1.);
				float burst = 1. - remaining * remaining * remaining; // easeOutCubic
				float advance = floor(uCycle) + burst;
				float patternX = p.x / arrowPitch - 4. * uDrift - advance;
				float chevron = patternX + setback / arrowPitch;
				float distancePx = abs(fract(chevron) - 0.5) * arrowPitch;
				// The two tips fade into a dimmer strip of light.
				const float chevronHalfWidth = ${STRIPE.chevronHalfWidth.toFixed(1)};
				const float gapWidth = 1.;
				float nose = step(0.5, fract(chevron)) * max(0., 1. - wing);
				float chevronFade = tipFade(chevronHalfWidth - distancePx, mix(0.30, 0.18, nose), tipY);
				float stripeFade = tipFade(distancePx - chevronHalfWidth - gapWidth, 0.36, tipY);
				// Figma 244:1913 has a brighter centre and softer corners at each stripe end.
				float endFade = 1. - smoothstep(0., 16., -edge.x);
				float corner = dy / halfStripe;
				float brightness = 1. - endFade * (0.18 + 0.09 * corner * corner);

				// Reverse the bend with each tricolor change, keeping the middle stripe anchored.
				float colorMix = smoothstep(0.4, 0.6, phase);
				float bend = mix(0.3, -0.3, mod(floor(uCycle), 2.));
				float gradientY = (p.y - ${(STRIPE.height / 2).toFixed(1)}) / ${(STRIPE.height / 2).toFixed(1)};
				float gradientX = patternX + mix(bend, -bend, colorMix) * gradientY * gradientY;
				float t = fract(gradientX / 6.);
				vec2 variation = uGradients[int(row)];
				const float tau = 6.2831853;
				// Bound the speed variation across successive loops.
				float u = fract(t + variation.x * sin(3. * tau * t) + variation.y * sin(2. * tau * uDrift)) * 0.8;
				float pink = smoothstep(0., 0.25, u) * (1. - smoothstep(0.25, 0.55, u));
				float peach = smoothstep(0.25, 0.55, u) * (1. - smoothstep(0.55, 0.8, u));
				vec3 weights = vec3(pink, peach, 1. - pink - peach);
				// The gradient follows its row, while all chevrons change color together.
				int i = int(uCycle) % 3;
				mat3 palette = mat3(uPalette[i], uPalette[(i + 1) % 3], uPalette[(i + 2) % 3]);
				vec3 color = palette * mix(weights, weights.zxy, burst);
				vec3 chevronColor = mix(uChevron[i], uChevron[(i + 1) % 3], colorMix);

				// Figma 244:1943: lighter transition across the gap, softer at the top and bottom.
				float gapX = 0.5 + (distancePx - chevronHalfWidth - gapWidth * 0.5) / 56.;
				float blue = texture2D(uGap, vec2(gapX, tipY)).b;
				float gapLight = mix(0.16, 0.70, clamp((blue * 255. - 30.) / (138. - 30.), 0., 1.));
				vec3 gapColor = mix(chevronColor, color, smoothstep(0.15, 0.85, gapX));
				const vec3 unlit = vec3(28. / 255.);
				vec3 lit = (chevronColor - unlit) * chevronFade + (color - unlit) * stripeFade;
				lit += (gapColor - unlit) * gapLight * (1. - chevronFade - stripeFade);
				gl_FragColor.rgb = (unlit + brightness * lit) * coverage.x * coverage.y;
			}
		`,
	});
	return new THREE.Mesh(geometry, material);
}
