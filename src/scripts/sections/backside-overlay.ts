import * as THREE from 'three';
import hackClubSvg from '../../assets/ph3/hackclub.svg?raw';
import purdueHackersSvg from '../../assets/ph3/purdue-hackers.svg?raw';
import arenaSvg from '../../assets/stickers/arena.svg?raw';
import githubSvg from '../../assets/stickers/github.svg?raw';
import linkedinSvg from '../../assets/stickers/linkedin.svg?raw';
import xInnerSvg from '../../assets/stickers/x-inner.svg?raw';
import xMarkSvg from '../../assets/stickers/x-mark.svg?raw';
import xOuterSvg from '../../assets/stickers/x-outer.svg?raw';
import {
	PROJECT_MOSAIC_MASKS_GLSL,
	type ProjectMaskUniforms,
} from '../horizons-mask';
import { PJ1_LEFT_PX, PJ1_WIDTH_PX } from './pj1-horizons';
import { PJ2_LEFT_PX, PJ2_WIDTH_PX } from './pj2-midnight';
import { PJ3_LEFT_PX, PJ3_WIDTH_PX } from './pj3-bloom';
import { SHOW_ALL_PROJECTS } from '../../lib/flags';
import { PH4_SECTION_PX } from './ph4-bento';
import { PH4_FOOTER_PX } from './ph4-footer';
import { DVD2_BACKSIDE_SWATCHES, DVD2_GRID, DVD2_SECTION_PX, DVD2_SWATCH_X } from './dvd2-flipdots';
import { dvd3SectionPx, paintDvd3Backside } from './dvd3';
import { drawTextBlock, loadImage as loadPh5Image, paintPh8, PH5_BIO, PH5_INTRO_WIDTH_PX, PH5_PHOTO, PH5_SECTION_PX } from './ph5';
import { paintPh6Backside, PH6_BACKSIDE_CODE_URL } from './ph6';
import { paintPh7Backside } from './ph7';
import { PJ4_LEFT_PX, PJ4_WIDTH_PX } from './pj4-warp';
import { PH3_PAPERS_WIDTH_PX, PH3_SECTION_PX } from './ph3-cards';
import {
	PH1_WIDTH_PX,
	PH2_SECTION_PX,
	RIBBON_HEIGHT_PX,
	type OutwardSurfaceSampler,
} from '../ribbon-content';
import { DVD1_SECTION_PX, DVD1_WINDOW_PX } from './stripe-divider';
import { SECTION_HEADER_PX } from './work-header';

const TEXTURE_SCALE = 2;
// The white inner face chords cut about 0.002 units into the curve.
// Leave room for the tilted triangles and depth rounding during scroll.
const INNER_SURFACE_OFFSET_EPS = 0.005;
const INNER_HEADER_OFFSET_EPS = INNER_SURFACE_OFFSET_EPS + 0.0004;
// Keep the project header border in front of the independently tessellated cards.
const PROJECT_HEADER_OFFSET_EPS = INNER_SURFACE_OFFSET_EPS + 0.002;
const LUMINATOR_FONT_FAMILY = 'Luminator 8X16';
const LUMINATOR_FONT_URL = '/fonts/luminator-8x16.otf';
const ALLO_FONT_FAMILY = 'Allo';
const ALLO_FONT_URL = '/fonts/allo-medium.otf';
const PROJECT_CARD_INSET_PX = 8;

const VERT_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
${PROJECT_MOSAIC_MASKS_GLSL}
void main() {
	if (projectMosaicCoverage(gl_FragCoord.xy) > 0.5) {
		discard;
	}
	gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
}
`;

interface BacksideSection {
	startPx: number;
	widthPx: number;
	heightPx: number;
	canvas: HTMLCanvasElement;
	texture: THREE.CanvasTexture;
	material: THREE.ShaderMaterial;
	mesh: THREE.Mesh;
}

// Monochrome black-on-white backside variants of the PH2 social stickers (Figma 49:5240)
const BACK_LINKEDIN_SVG = linkedinSvg
	.replaceAll('fill="#0A66C2"', 'fill="white"')
	.replace(
		/(<path id="Vector_3"[^>]*?)fill="white"/,
		'$1fill="black"',
	);

const BACK_X_OUTER_SVG = xOuterSvg.replace(
	'xlink:href="#stroke0_17_816" fill="black"',
	'xlink:href="#stroke0_17_816" fill="white"',
);

const BACK_X_INNER_SVG = xInnerSvg
	.replace(
		'xlink:href="#stroke0_17_821" fill="black"',
		'xlink:href="#stroke0_17_821" fill="white"',
	)
	.replace('stroke="#202020"', 'stroke="black"');

const BACK_X_MARK_SVG = xMarkSvg.replace(
	/(<path id="Vector"[^>]*?)fill="white"/,
	'$1fill="black"',
);

// Solid black backside variants of the PH3 logos (Figma 49:5259)
const BACK_HACKCLUB_SVG = hackClubSvg.replaceAll('fill="white"', 'fill="black"');
const BACK_PURDUE_HACKERS_SVG = purdueHackersSvg.replaceAll(
	'fill="#FCD202"',
	'fill="black"',
);

interface StickerDrawSpec {
	cx: number;
	cy: number;
	rotationDeg: number;
	layers: {
		svg: string;
		x: number;
		y: number;
		w: number;
		h: number;
	}[];
}

// Exact front-side coordinates from Figma 17:635; drawn under horizontal mirror across PH2 (1705px)
const BACKSIDE_STICKERS: StickerDrawSpec[] = [
	{
		cx: 226 + 146.697 * 0.5,
		cy: 18 + 95.168 * 0.5,
		rotationDeg: 0,
		layers: [
			{
				svg: arenaSvg,
				x: -154.879 * 0.5,
				y: -100.94 * 0.5,
				w: 154.879,
				h: 100.94,
			},
		],
	},
	{
		cx: 542 + 106.13 * 0.5,
		cy: 64 + 106.13 * 0.5,
		rotationDeg: 3.63,
		layers: [
			{
				svg: githubSvg,
				x: -56,
				y: -56,
				w: 112,
				h: 115,
			},
		],
	},
	{
		cx: 937 + 114.148 * 0.5,
		cy: 18 + 114.148 * 0.5,
		rotationDeg: 8.82,
		layers: [
			{ svg: BACK_X_OUTER_SVG, x: -56, y: -56, w: 112, h: 112 },
			{ svg: BACK_X_INNER_SVG, x: -54, y: -54, w: 108, h: 108 },
			{ svg: BACK_X_MARK_SVG, x: 14.45 - 50, y: 16.99 - 50, w: 71.686, h: 65.252 },
		],
	},
	{
		cx: 1312 + 114.592 * 0.5,
		cy: 54 + 114.592 * 0.5,
		rotationDeg: -9.12,
		layers: [
			{
				svg: BACK_LINKEDIN_SVG,
				x: -56,
				y: -56,
				w: 112,
				h: 112,
			},
		],
	},
];

function loadImage(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

function loadSvgImage(svgRaw: string): Promise<HTMLImageElement | null> {
	return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgRaw)}`);
}

function traceRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	const radius = Math.min(r, w * 0.5, h * 0.5);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

function strokeInsetCard(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	radius: number,
	borderWidth: number,
) {
	const inset = borderWidth * 0.5;
	traceRoundedRect(
		ctx,
		x + inset,
		y + inset,
		w - borderWidth,
		h - borderWidth,
		Math.max(0, radius - inset),
	);
	ctx.fillStyle = '#ffffff';
	ctx.fill();
	ctx.lineWidth = borderWidth;
	ctx.strokeStyle = '#000000';
	ctx.stroke();
}

// Builds a curved strip flush with the inner (-U) face of the spiral.
// UV x=0 is the viewer's LEFT on the inner face (sEnd) and x=1 is the viewer's RIGHT (sStart),
// matching the horizontal orientation of the Figma backside frames directly.
function buildRibbonStripGeometry(
	sampler: OutwardSurfaceSampler,
	startPx: number,
	widthPx: number,
	radialThickness: number,
	faceHeight: number,
	yBotWorld = -faceHeight * 0.5,
	yTopWorld = faceHeight * 0.5,
	surfaceEps = INNER_SURFACE_OFFSET_EPS,
	outward = false,
): THREE.BufferGeometry {
	const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
	const sStart = startPx * worldPerPx;
	const sEnd = Math.min(
		sampler.totalOutwardLength,
		(startPx + widthPx) * worldPerPx,
	);
	const span = Math.max(0, sEnd - sStart);
	const uMax = widthPx > 0 ? span / (widthPx * worldPerPx) : 0;

	const subdivisions = Math.max(
		24,
		Math.min(256, Math.round(widthPx / 12)),
	);

	const positions: number[] = [];
	const uvs: number[] = [];

	if (span > 1e-4) {
		const halfA = radialThickness * 0.5;
		const radialOffset = outward ? halfA + surfaceEps : -(halfA + surfaceEps);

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
				.addScaledVector(sample.U, radialOffset);
			topPts.push(base.clone().addScaledVector(sample.upDir, yTopWorld));
			botPts.push(base.clone().addScaledVector(sample.upDir, yBotWorld));
			// Keeping the same u direction on the outward face un-mirrors the horizontally flipped backside art so it reads forward.
			uVals.push(forwardIsRight ? 1 - frac * uMax : frac * uMax);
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

		const flipWinding = outward ? !forwardIsRight : forwardIsRight;
		for (let i = 0; i < subdivisions; i++) {
			const bl = botPts[i];
			const br = botPts[i + 1];
			const tr = topPts[i + 1];
			const tl = topPts[i];
			const u0 = uVals[i];
			const u1 = uVals[i + 1];

			if (flipWinding) {
				pushTri(br, u1, 0, bl, u0, 0, tl, u0, 1);
				pushTri(br, u1, 0, tl, u0, 1, tr, u1, 1);
			} else {
				pushTri(bl, u0, 0, br, u1, 0, tr, u1, 1);
				pushTri(bl, u0, 0, tr, u1, 1, tl, u0, 1);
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

// Static artwork for the inner face of the spiral:
// - PH1 Backside (Figma 49:5222)
// - PH2 Backside (Figma 49:5240)
// - PH3 Backside (Figma 49:5259)
// - DVD1A Backside (Figma 49:5272)
// - Section Header Backside (Figma 49:5298) for Work & Projects
// - Project backs (Figma 50:6931, 50:7517, 50:7707)
export class BacksideOverlay {
	readonly group = new THREE.Group();
	private readonly ph1: BacksideSection;
	private readonly ph2: BacksideSection;
	private readonly ph3: BacksideSection;
	private readonly dvd1: BacksideSection;
	private readonly ph4: BacksideSection | null;
	private readonly dvd2: BacksideSection;
	private readonly ph5: BacksideSection;
	private readonly dvd3: BacksideSection;
	private readonly workHeader: BacksideSection;
	private readonly projectsHeader: BacksideSection;
	private readonly aboutHeader: BacksideSection;
	private readonly ph4Footer: BacksideSection | null;
	private readonly sections: BacksideSection[];
	private readonly onUpdate?: () => void;
	private luminatorReady = false;
	private alloReady = false;
	private stickerImages: (HTMLImageElement | null)[][] = [];
	private hackClubImg: HTMLImageElement | null = null;
	private purdueHackersImg: HTMLImageElement | null = null;
	private disposed = false;

	/** Once the logos and fonts are painted. */
	readonly artReady: Promise<void>;

	constructor(
		renderer: THREE.WebGLRenderer,
		sampler: OutwardSurfaceSampler,
		radialThickness: number,
		faceHeight: number,
		projectMaskUniforms: ProjectMaskUniforms,
		onUpdate?: () => void,
	) {
		this.onUpdate = onUpdate;
		const maxTexSize = renderer.capabilities.maxTextureSize || 4096;
		const maxAnisotropy = Math.min(
			16,
			renderer.capabilities.getMaxAnisotropy(),
		);
		const worldPerPx = faceHeight / RIBBON_HEIGHT_PX;
		const headerBotWorld =
			faceHeight * 0.5 - SECTION_HEADER_PX.border * worldPerPx;
		const headerTopWorld =
			headerBotWorld + SECTION_HEADER_PX.height * worldPerPx;

		const footerTopWorld =
			-faceHeight * 0.5 + PH4_FOOTER_PX.border * worldPerPx;
		const footerBotWorld =
			footerTopWorld - PH4_FOOTER_PX.height * worldPerPx;

		const makeSection = (
			startPx: number,
			widthPx: number,
			heightPx = RIBBON_HEIGHT_PX,
			yBotWorld = -faceHeight * 0.5,
			yTopWorld = faceHeight * 0.5,
			surfaceEps = INNER_SURFACE_OFFSET_EPS,
		): BacksideSection => {
			const scale = Math.min(TEXTURE_SCALE, maxTexSize / widthPx);
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(widthPx * scale));
			canvas.height = Math.max(1, Math.round(heightPx * scale));

			const texture = new THREE.CanvasTexture(canvas);
			texture.anisotropy = maxAnisotropy;
			texture.minFilter = THREE.LinearMipmapLinearFilter;
			texture.magFilter = THREE.LinearFilter;
			texture.wrapS = THREE.ClampToEdgeWrapping;
			texture.wrapT = THREE.ClampToEdgeWrapping;

			const material = new THREE.ShaderMaterial({
				vertexShader: VERT_SHADER,
				fragmentShader: FRAG_SHADER,
				uniforms: {
					uMap: { value: texture },
					...projectMaskUniforms,
				},
				polygonOffset: true,
				polygonOffsetFactor: 1,
				polygonOffsetUnits: 1,
			});

			const geometry = buildRibbonStripGeometry(
				sampler,
				startPx,
				widthPx,
				radialThickness,
				faceHeight,
				yBotWorld,
				yTopWorld,
				surfaceEps,
				false,
			);
			const mesh = new THREE.Mesh(geometry, material);
			this.group.add(mesh);

			return { startPx, widthPx, heightPx, canvas, texture, material, mesh };
		};

		this.ph1 = makeSection(0, PH1_WIDTH_PX);
		this.ph2 = makeSection(
			PH2_SECTION_PX.left,
			PH2_SECTION_PX.right - PH2_SECTION_PX.left,
		);
		this.ph3 = makeSection(
			PH3_SECTION_PX.left,
			PH3_SECTION_PX.right - PH3_SECTION_PX.left,
		);
		this.dvd1 = makeSection(DVD1_SECTION_PX.left, DVD1_SECTION_PX.width);
		// HIDE-ALL-PROJECTS: no PH4 backside. To revert, always make it.
		this.ph4 = SHOW_ALL_PROJECTS ? makeSection(PH4_SECTION_PX.left, PH4_SECTION_PX.width) : null;
		this.dvd2 = makeSection(DVD2_SECTION_PX.left, DVD2_SECTION_PX.width);
		this.ph5 = makeSection(PH5_SECTION_PX.left, PH5_SECTION_PX.width);
		const dvd3 = dvd3SectionPx(sampler, faceHeight);
		this.dvd3 = makeSection(dvd3.left, dvd3.width);
		this.workHeader = makeSection(
			PH3_SECTION_PX.left,
			PH3_SECTION_PX.right - PH3_SECTION_PX.left,
			SECTION_HEADER_PX.height,
			headerBotWorld,
			headerTopWorld,
			INNER_HEADER_OFFSET_EPS,
		);
		this.projectsHeader = makeSection(
			PJ1_LEFT_PX,
			PH4_SECTION_PX.left + PH4_SECTION_PX.width - PJ1_LEFT_PX,
			SECTION_HEADER_PX.height,
			headerBotWorld,
			headerTopWorld,
			PROJECT_HEADER_OFFSET_EPS,
		);
		this.aboutHeader = makeSection(
			PH5_SECTION_PX.left,
			PH5_INTRO_WIDTH_PX,
			SECTION_HEADER_PX.height,
			headerBotWorld,
			headerTopWorld,
			INNER_HEADER_OFFSET_EPS,
		);
		// HIDE-ALL-PROJECTS: no footer backside. To revert, always make it.
		this.ph4Footer = SHOW_ALL_PROJECTS
			? makeSection(
				PH4_FOOTER_PX.left,
				PH4_FOOTER_PX.width,
				PH4_FOOTER_PX.height,
				footerBotWorld,
				footerTopWorld,
				PROJECT_HEADER_OFFSET_EPS,
			)
			: null;
		const horizons = makeSection(PJ1_LEFT_PX, PJ1_WIDTH_PX);
		const midnight = makeSection(PJ2_LEFT_PX, PJ2_WIDTH_PX);
		const bloom = makeSection(PJ3_LEFT_PX, PJ3_WIDTH_PX);
		const warp = makeSection(PJ4_LEFT_PX, PJ4_WIDTH_PX);
		this.sections = [
			this.ph1,
			this.ph2,
			this.ph3,
			this.dvd1,
			...(this.ph4 ? [this.ph4] : []),
			this.dvd2,
			this.ph5,
			this.dvd3,
			this.workHeader,
			this.projectsHeader,
			this.aboutHeader,
			...(this.ph4Footer ? [this.ph4Footer] : []),
			horizons,
			midnight,
			bloom,
			warp,
		];

		this.paintPh1();
		this.paintPh2();
		this.paintPh3();
		this.paintDvd1();
		this.paintPh4();
		this.paintDvd2();
		this.paintPh5();
		this.paintDvd3();
		void this.loadPh5Assets();
		this.paintSectionHeader(this.workHeader, 'Work');
		this.paintSectionHeader(this.projectsHeader, 'Projects');
		this.paintSectionHeader(this.aboutHeader, 'About');
		this.paintPh4Footer();
		this.paintProjectCard(horizons);
		this.paintProjectCard(midnight);
		this.paintProjectCard(bloom);
		this.paintProjectCard(warp);
		this.artReady = Promise.all([this.loadAssets(), this.loadProjectArtwork(horizons, midnight, bloom, warp)]).then(() => {});
	}

	/** What is painted black in a part of the ribbon (ribbon px, within one section), as solid upright bars: x0, y0, x1, y1 each. */
	ink(x: number, y: number, w: number, h: number): number[] {
		const section = this.sections.find((s) => s.heightPx === RIBBON_HEIGHT_PX && x >= s.startPx && x + w <= s.startPx + s.widthPx);
		const step = 4;
		const cols = Math.floor(w / step);
		const rows = Math.floor(h / step);
		const canvas = document.createElement('canvas');
		canvas.width = cols;
		canvas.height = rows;
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		const bars: number[] = [];
		if (!section || !ctx) return bars;
		const scaleX = section.canvas.width / section.widthPx;
		const scaleY = section.canvas.height / section.heightPx;
		// The backside is painted as seen from inside, so it runs the other way along the ribbon.
		const right = section.startPx + section.widthPx;
		ctx.imageSmoothingQuality = 'high';
		ctx.translate(cols, 0);
		ctx.scale(-1, 1);
		ctx.drawImage(section.canvas, (right - x - w) * scaleX, y * scaleY, w * scaleX, h * scaleY, 0, 0, cols, rows);
		const { data } = ctx.getImageData(0, 0, cols, rows);
		for (let col = 0; col < cols; col++) {
			for (let row = 0, from = -1; row <= rows; row++) {
				if (row < rows && data[(row * cols + col) * 4] < 150) {
					if (from < 0) from = row;
				} else if (from >= 0) {
					bars.push(x + col * step, y + from * step, x + (col + 1) * step, y + row * step);
					from = -1;
				}
			}
		}
		return bars;
	}

	// Figma 86:9837: the five carousel columns outlined, mirrored across the section like the other backs.
	private paintPh4() {
		if (!this.ph4) return;
		const { canvas, texture, widthPx, heightPx } = this.ph4;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);
		for (let column = 0; column < 5; column++) {
			strokeInsetCard(ctx, widthPx - (8 + column * 250) - 242, 9, 242, 182, 8, 4);
		}
		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 86:9822 ("PH4 Footer Backside"): 1.5px black-bordered white bar with the mirrored Allo label on the right.
	private paintPh4Footer() {
		if (!this.ph4Footer) return;
		const { canvas, texture, widthPx, heightPx } = this.ph4Footer;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);
		const border = PH4_FOOTER_PX.border;
		ctx.lineWidth = border;
		ctx.strokeStyle = '#000000';
		ctx.strokeRect(border * 0.5, border * 0.5, widthPx - border, heightPx - border);

		ctx.translate(widthPx - 12, heightPx * 0.5);
		ctx.scale(-1, 1);
		ctx.fillStyle = '#000000';
		ctx.font = this.alloReady
			? `500 22.5px "${ALLO_FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`
			: '500 22.5px -apple-system, BlinkMacSystemFont, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillText('View All Projects', 0, 1);
		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 58:8201 ("DVD2 Backside"): the flip-dot grid and swatch blocks as solid black, mirrored behind DVD2.
	private paintDvd2() {
		const { canvas, texture, widthPx, heightPx } = this.dvd2;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);
		ctx.fillStyle = '#000000';
		for (let row = 0; row < DVD2_GRID.rows; row++) {
			for (let col = 0; col < DVD2_GRID.cols; col++) {
				ctx.beginPath();
				ctx.arc(widthPx - (DVD2_GRID.x + col * DVD2_GRID.pitch), DVD2_GRID.y + row * DVD2_GRID.pitch, DVD2_GRID.radius, 0, Math.PI * 2);
				ctx.fill();
			}
		}
		for (const { y, h } of DVD2_BACKSIDE_SWATCHES) {
			ctx.beginPath();
			ctx.roundRect(widthPx - DVD2_SWATCH_X - 50, y, 50, h, 4);
			ctx.fill();
		}
		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 166:1541 (PH5 backside), mirrored behind PH5: the self-portrait's slot outlined and the bio in black; then
	// PH6's (166:1544, ph6.ts) and PH7's (205:153, ph7.ts), drawn once their fonts and the Spotify code have loaded. The rest is white.
	private paintPh5(code: HTMLImageElement | null = null, fontsReady = false) {
		const { canvas, texture, widthPx, heightPx } = this.ph5;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);
		ctx.save();
		ctx.translate(widthPx, 0);
		ctx.scale(-1, 1);
		drawTextBlock(ctx, PH5_BIO, '#000000');
		// PH6 (Figma 166:1544): the favourite things frozen mid-morph and the album panel, in black.
		if (fontsReady) paintPh6Backside(ctx, code);
		// PH7 (Figma 205:153): "Random Photos of" with the grey word block, and the slots' outlines.
		if (fontsReady) paintPh7Backside(ctx);
		paintPh8(ctx, true);
		ctx.restore();
		strokeInsetCard(ctx, widthPx - PH5_PHOTO.x - PH5_PHOTO.size, PH5_PHOTO.y, PH5_PHOTO.size, PH5_PHOTO.size, PH5_PHOTO.radius, 4);
		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 244:1985 (DVD3 backside): mirrored monochrome chevron stripes.
	private paintDvd3() {
		const { canvas, texture, widthPx, heightPx } = this.dvd3;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);
		ctx.save();
		ctx.translate(widthPx, 0);
		ctx.scale(-1, 1);
		paintDvd3Backside(ctx, widthPx);
		ctx.restore();
		ctx.restore();
		texture.needsUpdate = true;
	}

	private async loadPh5Assets() {
		const [code] = await Promise.all([
			loadPh5Image(PH6_BACKSIDE_CODE_URL),
			document.fonts.load(`48px "${LUMINATOR_FONT_FAMILY}"`, 'RANDOM').catch(() => []),
			document.fonts.load('16px "Luminator 4X7"').catch(() => []),
			// PH5's bio and PH8's heading draw in the "Allo About" cut.
			document.fonts.load('500 14px "Allo About"').catch(() => []),
		]);
		if (this.disposed) return;
		this.paintPh5(code, true);
		this.onUpdate?.();
	}

	private async loadProjectArtwork(
		horizons: BacksideSection,
		midnight: BacksideSection,
		bloom: BacksideSection,
		warp: BacksideSection,
	) {
		const [horizonsArt, midnightOblique, midnightFace, crows, bloomLogo, warpArt] = await Promise.all([
			loadImage('/images/horizons-backside.svg'),
			loadImage('/images/midnight/backside-oblique.svg'),
			loadImage('/images/midnight/backside-face.svg'),
			loadImage('/images/midnight/crows.png'),
			loadImage('/images/bloom/logo.png'),
			loadImage('/images/warp/backside.svg'),
		]);
		if (this.disposed) return;

		if (horizonsArt) {
			this.paintProjectCard(horizons, (ctx, width, height) => {
				ctx.drawImage(horizonsArt, 0, 0, width, height);
			});
		}
		this.paintProjectCard(midnight, (ctx, width, height) => {
			strokeInsetCard(ctx, 0, 0, width, height, 8, 4);
			const centerX = width * 0.5;
			const centerY = height * 0.5;

			if (midnightOblique) {
				ctx.drawImage(
					midnightOblique,
					centerX + 40.96 - 271.736 / 2,
					centerY - 4.6 - 95.441 / 2,
					271.736,
					95.441,
				);
			}
			if (midnightFace) {
				ctx.save();
				ctx.translate(centerX + 42.21, centerY - 6.48);
				ctx.rotate(THREE.MathUtils.degToRad(-4.25));
				ctx.drawImage(midnightFace, -266.573 / 2, -77.512 / 2, 266.573, 77.512);
				ctx.restore();
			}
			if (crows) {
				const crowWidth = 101.461;
				const crowHeight = 89.093;
				const crowX = centerX - 127.27 - crowWidth / 2;
				const crowY = centerY + 4.55 - crowHeight / 2;
				ctx.save();
				ctx.beginPath();
				ctx.rect(crowX, crowY, crowWidth, crowHeight);
				ctx.clip();
				ctx.drawImage(
					crows,
					crowX - crowWidth * 0.0428,
					crowY - crowHeight * 0.1071,
					crowWidth * 1.9417,
					crowHeight * 3.182,
				);
				ctx.restore();
			}
		});
		if (bloomLogo) {
			this.paintProjectCard(bloom, (ctx, width, height) => {
				strokeInsetCard(ctx, 0, 0, width, height, 8, 4);
				ctx.drawImage(bloomLogo, 308, 51, 262.4, 81.981);
			});
		}
		if (warpArt) {
			this.paintProjectCard(warp, (ctx, width, height) => {
				ctx.drawImage(warpArt, 0, 0, width, height);
			});
		}
		this.onUpdate?.();
	}

	private paintProjectCard(
		section: BacksideSection,
		drawCard: (ctx: CanvasRenderingContext2D, width: number, height: number) => void =
			(ctx, width, height) => strokeInsetCard(ctx, 0, 0, width, height, 8, 4),
	) {
		const { canvas, texture, widthPx, heightPx } = section;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const inset = PROJECT_CARD_INSET_PX;

		ctx.save();
		ctx.scale(canvas.width / widthPx, canvas.height / heightPx);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);

		// The Figma frames mirror the exported artwork as a single card.
		ctx.translate(widthPx - inset, inset);
		ctx.scale(-1, 1);
		drawCard(ctx, widthPx - 2 * inset, heightPx - 2 * inset);
		ctx.restore();
		texture.needsUpdate = true;
	}

	private async loadAssets() {
		const luminatorPromise = (async () => {
			try {
				if (
					typeof FontFace !== 'undefined' &&
					typeof document !== 'undefined'
				) {
					const face = new FontFace(
						LUMINATOR_FONT_FAMILY,
						`url(${LUMINATOR_FONT_URL})`,
						{ weight: '400', style: 'normal' },
					);
					const loaded = await face.load();
					document.fonts.add(loaded);
					this.luminatorReady = true;
				}
			} catch {
				try {
					await document.fonts?.load(
						`400 49.778px "${LUMINATOR_FONT_FAMILY}"`,
					);
					this.luminatorReady = true;
				} catch {
					// Fallback monospace already painted
				}
			}
		})();

		const alloPromise = (async () => {
			try {
				if (
					typeof FontFace !== 'undefined' &&
					typeof document !== 'undefined'
				) {
					const face = new FontFace(
						ALLO_FONT_FAMILY,
						`url(${ALLO_FONT_URL})`,
						{ weight: '500', style: 'normal' },
					);
					const loaded = await face.load();
					document.fonts.add(loaded);
					this.alloReady = true;
				}
			} catch {
				try {
					await document.fonts?.load(`500 30px "${ALLO_FONT_FAMILY}"`);
					this.alloReady = true;
				} catch {
					// Fallback sans-serif already painted
				}
			}
		})();

		const stickersPromise = Promise.all(
			BACKSIDE_STICKERS.map((spec) =>
				Promise.all(spec.layers.map((layer) => loadSvgImage(layer.svg))),
			),
		);

		const [stickerImgs, hcImg, phImg] = await Promise.all([
			stickersPromise,
			loadSvgImage(BACK_HACKCLUB_SVG),
			loadSvgImage(BACK_PURDUE_HACKERS_SVG),
			luminatorPromise,
			alloPromise,
		]);

		if (this.disposed) return;
		this.stickerImages = stickerImgs;
		this.hackClubImg = hcImg;
		this.purdueHackersImg = phImg;

		this.paintPh1();
		this.paintPh2();
		this.paintPh3();
		this.paintSectionHeader(this.workHeader, 'Work');
		this.paintSectionHeader(this.projectsHeader, 'Projects');
		this.paintSectionHeader(this.aboutHeader, 'About');
		this.paintPh4Footer();
		this.onUpdate?.();
	}

	// Figma 49:5222 ("PH1 Backside"): mirrored Luminator headline on left + 4px bordered card on right
	private paintPh1() {
		const { canvas, texture, widthPx } = this.ph1;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const scaleX = canvas.width / widthPx;
		const scaleY = canvas.height / RIBBON_HEIGHT_PX;

		ctx.save();
		ctx.scale(scaleX, scaleY);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, RIBBON_HEIGHT_PX);

		// Mirrored headline block (left: 14, top: 12, width: 1008, height: 176)
		ctx.save();
		ctx.beginPath();
		ctx.rect(14, 12, 1008, 176);
		ctx.clip();
		ctx.translate(14 + 1008, 12);
		ctx.scale(-1, 1);

		ctx.fillStyle = '#000000';
		ctx.font = this.luminatorReady
			? `400 49.778px "${LUMINATOR_FONT_FAMILY}", monospace`
			: '400 49.778px monospace';
		ctx.textBaseline = 'top';
		ctx.textAlign = 'left';

		const topY = 88 - 77.78;
		const lineH = 51.852;
		ctx.fillText('IS A DESIGNER AND PROGRAMMER', 0, topY);
		ctx.fillText('          WHO IS SPIRALING INTO MADNESS', 0, topY + lineH);
		ctx.fillText('STUDYING CS @ PURDUE', 0, topY + lineH * 2);
		ctx.restore();

		// Right-side wordmark card outline (right: 8 -> left: 1041, top: 8, width: 656, height: 184)
		strokeInsetCard(ctx, widthPx - 8 - 656, 8, 656, 184, 8, 4);

		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 49:5240 ("PH2 Backside"): 13 static black Doto-style '<' chevrons + 4 mirrored monochrome stickers
	private paintPh2() {
		const { canvas, texture, widthPx } = this.ph2;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const scaleX = canvas.width / widthPx;
		const scaleY = canvas.height / RIBBON_HEIGHT_PX;

		ctx.save();
		ctx.scale(scaleX, scaleY);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, RIBBON_HEIGHT_PX);

		// 13 static black '<' chevrons (7-row x 4-col dot grid matching Doto Regular ROND 0)
		const chevronCount = 13;
		const pitchX = 1695 / chevronCount;
		const dotStep = 21.7;
		const dotSize = 18.8;
		const dotRadius = 3;
		const baseY = RIBBON_HEIGHT_PX * 0.5 - 3 * dotStep;
		const startX = 24;

		ctx.fillStyle = '#000000';
		for (let i = 0; i < chevronCount; i++) {
			const originX = startX + i * pitchX;
			for (let row = 0; row < 7; row++) {
				const col = Math.abs(row - 3);
				const x = originX + col * dotStep;
				const y = baseY + row * dotStep - dotSize * 0.5;
				traceRoundedRect(ctx, x, y, dotSize, dotSize, dotRadius);
				ctx.fill();
			}
		}

		// 4 mirrored monochrome stickers overlaid on top of the chevrons
		ctx.save();
		ctx.translate(widthPx, 0);
		ctx.scale(-1, 1);
		for (let i = 0; i < BACKSIDE_STICKERS.length; i++) {
			const spec = BACKSIDE_STICKERS[i];
			const imgs = this.stickerImages[i];
			if (!imgs) continue;

			ctx.save();
			ctx.translate(spec.cx, spec.cy);
			ctx.rotate((spec.rotationDeg * Math.PI) / 180);
			for (let j = 0; j < spec.layers.length; j++) {
				const img = imgs[j];
				const layer = spec.layers[j];
				if (img) {
					ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
				}
			}
			ctx.restore();
		}
		ctx.restore();

		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 49:5259 ("PH3 Backside"): two 4px bordered cards with mirrored black Purdue Hackers (left) & Hack Club (right)
	private paintPh3() {
		const { canvas, texture, widthPx } = this.ph3;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const scaleX = canvas.width / widthPx;
		const scaleY = canvas.height / RIBBON_HEIGHT_PX;

		ctx.save();
		ctx.scale(scaleX, scaleY);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, RIBBON_HEIGHT_PX);

		// The inner face reads in reverse, so the paper area precedes both card backs.
		this.paintPh3PaperBack(ctx);
		ctx.translate(PH3_PAPERS_WIDTH_PX, 0);

		// Left card (Purdue Hackers mirrored)
		strokeInsetCard(ctx, 8, 8, 656, 184, 8, 4);
		if (this.purdueHackersImg) {
			ctx.save();
			ctx.translate(8 + 270 + 116, 8 + 34);
			ctx.scale(-1, 1);
			ctx.drawImage(this.purdueHackersImg, 0, 0, 116, 116);
			ctx.restore();
		}

		// Right card (Hack Club mirrored)
		strokeInsetCard(ctx, 684, 8, 656, 184, 8, 4);
		if (this.hackClubImg) {
			ctx.save();
			ctx.translate(684 + 201 + 254, 8 + 47);
			ctx.scale(-1, 1);
			ctx.drawImage(this.hackClubImg, 0, 0, 254, 89);
			ctx.restore();
		}

		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 59:8282 / 59:8286: hazard-striped panel behind the taped papers with a mirrored "TEMPORARY?" tag
	private paintPh3PaperBack(ctx: CanvasRenderingContext2D) {
		const panel = { x: 8, y: 8, w: 410, h: 184 };
		const stripe = { period: 96, width: 34, lean: 0.7, offset: 18 };

		ctx.save();
		ctx.beginPath();
		ctx.rect(panel.x, panel.y, panel.w, panel.h);
		ctx.clip();
		ctx.fillStyle = '#000000';
		const shift = stripe.lean * panel.h;
		for (let k = -2; k <= Math.ceil((panel.w + shift) / stripe.period); k++) {
			const topX = panel.x + stripe.offset + k * stripe.period;
			ctx.beginPath();
			ctx.moveTo(topX, panel.y);
			ctx.lineTo(topX + stripe.width, panel.y);
			ctx.lineTo(topX + stripe.width - shift, panel.y + panel.h);
			ctx.lineTo(topX - shift, panel.y + panel.h);
			ctx.closePath();
			ctx.fill();
		}
		ctx.restore();

		const tag = { x: 107, y: 79, w: 212, h: 42 };
		ctx.fillStyle = '#ffffff';
		traceRoundedRect(ctx, tag.x, tag.y, tag.w, tag.h, 4);
		ctx.fill();
		strokeInsetCard(ctx, tag.x, tag.y, tag.w, tag.h, 4, 2);

		ctx.save();
		ctx.translate(tag.x + tag.w / 2, tag.y + tag.h / 2);
		ctx.scale(-1, 1);
		ctx.fillStyle = '#000000';
		ctx.font = this.alloReady
			? `500 30px "${ALLO_FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`
			: '500 30px -apple-system, BlinkMacSystemFont, sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText('TEMPORARY?', 0, 1);
		ctx.restore();
	}

	// Figma 49:5272 ("DVD1A Backside"): 19 static white rectangles with black borders aligned behind DVD1 panels
	private paintDvd1() {
		const { canvas, texture, widthPx, startPx } = this.dvd1;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const scaleX = canvas.width / widthPx;
		const scaleY = canvas.height / RIBBON_HEIGHT_PX;

		ctx.save();
		ctx.scale(scaleX, scaleY);
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, RIBBON_HEIGHT_PX);

		const localMinX = DVD1_WINDOW_PX.minX - startPx;
		const top = DVD1_WINDOW_PX.minY;
		const height = DVD1_WINDOW_PX.maxY - DVD1_WINDOW_PX.minY;

		for (let i = 0; i < DVD1_WINDOW_PX.count; i++) {
			const x = localMinX + i * DVD1_WINDOW_PX.pitchPx;
			strokeInsetCard(ctx, x, top, DVD1_WINDOW_PX.widthPx, height, 2, 4);
		}

		ctx.restore();
		texture.needsUpdate = true;
	}

	// Figma 49:5298 ("Section Header Backside"): 4px black-bordered white bar with mirrored Allo label on the right
	private paintSectionHeader(section: BacksideSection, label: string) {
		const { canvas, texture, widthPx, heightPx } = section;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const scaleX = canvas.width / widthPx;
		const scaleY = canvas.height / heightPx;
		const border = SECTION_HEADER_PX.border;
		const inset = border * 0.5;

		ctx.save();
		ctx.scale(scaleX, scaleY);

		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, widthPx, heightPx);

		ctx.lineWidth = border;
		ctx.strokeStyle = '#000000';
		ctx.strokeRect(inset, inset, widthPx - border, heightPx - border);

		// Mirrored label positioned 19px from the right outer edge (15px inside the 4px border), vertically centered
		ctx.save();
		ctx.translate(widthPx - (border + 15), heightPx * 0.5);
		ctx.scale(-1, 1);
		ctx.fillStyle = '#000000';
		ctx.font = this.alloReady
			? `500 30px "${ALLO_FONT_FAMILY}", -apple-system, BlinkMacSystemFont, sans-serif`
			: '500 30px -apple-system, BlinkMacSystemFont, sans-serif';
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillText(label, 0, 1);
		ctx.restore();

		ctx.restore();
		texture.needsUpdate = true;
	}

	dispose() {
		this.disposed = true;
		for (const section of this.sections) {
			section.mesh.geometry.dispose();
			section.material.dispose();
			section.texture.dispose();
			this.group.remove(section.mesh);
		}
	}
}
