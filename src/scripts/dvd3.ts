import * as THREE from 'three';
import tileSvg from '../assets/dvd3-arrow.svg?raw';
import { PROJECT_MOSAIC_MASKS_GLSL, type ProjectMaskUniforms } from './horizons-mask';
import { PH5_SECTION_PX } from './ph5';
import { buildRibbonStripGeometry, type OutwardSurfaceSampler } from './ribbon-content';
import { WORDMARK_PALETTE } from './wordmark-wave';

// PH5's strip includes PH6 and PH7. DVD3 (Figma 235:1368) follows its trailing LEDs.
const COLUMNS = 28;
export const DVD3_SECTION_PX = {
	left: PH5_SECTION_PX.left + PH5_SECTION_PX.width,
	width: 1592,
} as const;

export function createDvd3(
	sampler: OutwardSurfaceSampler,
	thickness: number,
	height: number,
	masks: ProjectMaskUniforms,
	requestRender: () => void,
) {
	const { left, width } = DVD3_SECTION_PX;
	const geometry = buildRibbonStripGeometry(sampler, left, width, thickness, height);
	// Keep the exported tile (235:1445) as a two-tone mask, including its rounded corners.
	const mask = tileSvg.replace('#4F7995', 'white').replace('#00002B', 'black')
		.replace(/width="[^"]+" height="[^"]+"/, 'width="256" height="256"');
	const tile = new THREE.TextureLoader().load('data:image/svg+xml,' + encodeURIComponent(mask), requestRender);
	const material = new THREE.ShaderMaterial({
		uniforms: {
			...masks,
			uProgress: { value: 1 },
			uTile: { value: tile },
			uBg: { value: WORDMARK_PALETTE.map(c => c.bg) },
			uInk: { value: WORDMARK_PALETTE.map(c => c.ink) },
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
			uniform float uProgress;
			uniform sampler2D uTile;
			uniform vec3 uBg[3], uInk[3];
			${PROJECT_MOSAIC_MASKS_GLSL}
			void main() {
				if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) discard;
				gl_FragColor = vec4(0., 0., 0., 1.);
				const float columns = ${COLUMNS.toFixed(1)};
				const vec2 pitch = vec2(56.0951, 53.104);
				const vec2 tileSize = vec2(45.238, 45.792);
				const vec2 firstCenter = vec2(16., 24.) + tileSize * 0.5;
				vec2 p = vec2(vUv.x * ${width.toFixed(1)}, (1. - vUv.y) * 200.) - firstCenter;
				vec2 cell = floor(p / pitch + 0.5);
				if (cell.x < 0. || cell.x >= columns || cell.y < 0. || cell.y >= 3.) return;

				// Each row starts one column later. Grow each tile over eight columns.
				float index = cell.x + cell.y;
				const float growSteps = 8.;
				float stepPosition = uProgress * (columns - 1. + 2. + growSteps);
				float remaining = 1. - clamp((stepPosition - index) / growSteps, 0., 1.);
				float scale = 1. - remaining * remaining * remaining; // easeOutCubic
				if (scale <= 0.) return;
				vec2 offset = (p - cell * pitch) / (tileSize * scale);
				if (max(abs(offset.x), abs(offset.y)) > 0.5) return;
				vec4 tile = texture2D(uTile, 0.5 + offset * vec2(1., -1.));
				int row = int(cell.y);
				gl_FragColor.rgb = mix(uInk[row], uBg[row], tile.r) * tile.a;
			}
		`,
	});
	return new THREE.Mesh(geometry, material);
}
