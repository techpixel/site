import * as THREE from 'three';
import figureUrl from '../assets/phf-figure.png?url';
import { DVD3_SECTION_PX } from './dvd3';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { buildRibbonStripGeometry, RIBBON_HEIGHT_PX, type OutwardSurfaceSampler } from './ribbon-content';
import { WORDMARK_PALETTE } from './wordmark-wave';

// PH-Fin (PHF, Figma 244:1979): finishes the remaining 568px at the end of the spiral after DVD3.
// Three side-by-side 184x184 panels inside a 552x184 rounded card (x=8, y=8), cycling through
// the swapped accent/tricolor pairs with PH1's diagonal dot-morph animation.
export const PHF_SECTION_PX = {
	left: DVD3_SECTION_PX.left + DVD3_SECTION_PX.width,
	width: 568,
} as const;

const CARD_RECT = { x: 8, y: 8, width: 552, height: 184, panelSize: 184, radius: 8 } as const;

// Swapped palette matching Figma 244:2388 left-to-right: Crimson/Pink, Coral/Peach, Navy/Slate.
const SWAPPED_BG = [
	WORDMARK_PALETTE[0].ink, // #d7132d
	WORDMARK_PALETTE[1].ink, // #f17b5f
	WORDMARK_PALETTE[2].ink, // #00002b
];
const SWAPPED_STROKE = [
	WORDMARK_PALETTE[0].bg, // #eb8996
	WORDMARK_PALETTE[1].bg, // #f8bdaf
	WORDMARK_PALETTE[2].bg, // #4f7995
];

// Matches PH1's wordmark-wave.ts dot morph timing and diagonal sweep.
const DOT_CYCLE = {
	pitchPx: 33,
	holdS: 2.4,
	morphS: 1.35,
} as const;
const DOT_STAGGER = { x: 0.42, y: 0.14 } as const;
const AUTO_SWEEP_SPAN = 1 + DOT_STAGGER.x + DOT_STAGGER.y;

export interface PhfOverlay {
	mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
	update(dt: number, visible: boolean): boolean;
	dispose(): void;
}

export function createPhf(
	sampler: OutwardSurfaceSampler,
	thickness: number,
	height: number,
	masks: ProjectMaskUniforms,
	requestRender: () => void,
): PhfOverlay {
	const { left, width } = PHF_SECTION_PX;
	const geometry = buildRibbonStripGeometry(sampler, left, width, thickness, height);

	const figureTexture = new THREE.TextureLoader().load(figureUrl, requestRender);
	figureTexture.anisotropy = 8;

	const f = (n: number) => n.toFixed(4);
	const material = new THREE.ShaderMaterial({
		uniforms: {
			...masks,
			uFigure: { value: figureTexture },
			uDotProgress: { value: 0 },
			uColorOffset: { value: 0 },
			uBgPalette: { value: SWAPPED_BG },
			uStrokePalette: { value: SWAPPED_STROKE },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uFigure;
			uniform float uDotProgress;
			uniform float uColorOffset;
			uniform vec3 uBgPalette[3];
			uniform vec3 uStrokePalette[3];
			varying vec2 vUv;
			${PROJECT_MOSAIC_MASKS_GLSL}

			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
				gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);

				vec2 px = vec2(vUv.x * ${f(width)}, (1.0 - vUv.y) * ${f(RIBBON_HEIGHT_PX)});
				vec2 local = px - vec2(${f(CARD_RECT.x)}, ${f(CARD_RECT.y)});
				const vec2 cardSize = vec2(${f(CARD_RECT.width)}, ${f(CARD_RECT.height)});
				const float panelSize = ${f(CARD_RECT.panelSize)};
				const float radius = ${f(CARD_RECT.radius)};

				// Rounded-rect SDF for the 552x184 card.
				vec2 cardHalf = cardSize * 0.5;
				vec2 q = abs(local - cardHalf) - (cardHalf - radius);
				float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
				float aa = max(fwidth(dist), 0.5);
				float cardAlpha = 1.0 - smoothstep(-aa, aa, dist);
				if (cardAlpha < 0.01) return;

				// Scaling morphing dots (same diagonal sweep as PH1) across the full 552x184 card.
				float oldMask = 1.0;
				if (uDotProgress > 0.0001) {
					const float pitch = ${f(DOT_CYCLE.pitchPx)};
					vec2 cellCoord = local / pitch;
					vec2 cellLocal = fract(cellCoord) - 0.5;
					vec2 cellCenter = (floor(cellCoord) + 0.5) * pitch;
					float stagger =
						clamp(cellCenter.x / cardSize.x, 0.0, 1.0) * ${f(DOT_STAGGER.x)} +
						clamp(cellCenter.y / cardSize.y, 0.0, 1.0) * ${f(DOT_STAGGER.y)};
					float localP = clamp(uDotProgress * ${f(AUTO_SWEEP_SPAN)} - stagger, 0.0, 1.0);
					float easedP = localP * localP * (3.0 - 2.0 * localP);
					float r = 0.74 * (1.0 - easedP);
					float dotDist = length(cellLocal);
					float dotAa = max(fwidth(dotDist) * 0.85, 0.015);
					oldMask = 1.0 - smoothstep(r - dotAa, r + dotAa, dotDist);
				}

				int panel = clamp(int(floor(local.x / panelSize)), 0, 2);
				int prevIdx = (panel + int(uColorOffset + 0.5)) % 3;
				int nextIdx = (prevIdx + 1) % 3;
				vec3 bgColor = mix(uBgPalette[nextIdx], uBgPalette[prevIdx], oldMask);
				vec3 strokeColor = mix(uStrokePalette[nextIdx], uStrokePalette[prevIdx], oldMask);

				vec2 fUv = vec2(fract(local.x / panelSize), 1.0 - local.y / panelSize);
				// Recover the antialiased stroke mask from the #4f7995 (r=79) lines on #00002b (r=0).
				float mask = clamp(texture2D(uFigure, fUv).r * (255.0 / 79.0), 0.0, 1.0);
				vec3 cardColor = mix(bgColor, strokeColor, mask);
				gl_FragColor = vec4(cardColor * cardAlpha, 1.0);
			}
		`,
	});

	const mesh = new THREE.Mesh(geometry, material);

	let colorOffset = 0;
	let phaseClock = 0;
	let morphing = false;

	const update = (dt: number, visible: boolean): boolean => {
		if (!visible) return false;
		phaseClock += dt;
		if (!morphing) {
			if (phaseClock >= DOT_CYCLE.holdS) {
				phaseClock -= DOT_CYCLE.holdS;
				morphing = true;
			} else {
				return false;
			}
		}
		if (phaseClock >= DOT_CYCLE.morphS) {
			phaseClock -= DOT_CYCLE.morphS;
			morphing = false;
			colorOffset = (colorOffset + 1) % 3;
			material.uniforms.uColorOffset.value = colorOffset;
			material.uniforms.uDotProgress.value = 0;
			return true;
		}
		material.uniforms.uDotProgress.value = phaseClock / DOT_CYCLE.morphS;
		return true;
	};

	const dispose = () => {
		geometry.dispose();
		figureTexture.dispose();
		material.dispose();
	};

	return { mesh, update, dispose };
}
