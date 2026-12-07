import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import {
	HtmlRibbonRenderer,
	type OutwardSurfaceSampler,
} from './ribbon-content';
import { WordmarkWaveOverlay } from './wordmark-wave';
import { HeadlineDotMatrixOverlay } from './headline-dotmatrix';
import { ScrollHintOverlay } from './scroll-hint';
import { Ph2ArrowsOverlay } from './ph2-arrows';
import { SocialStickersOverlay } from './social-stickers';
import { Ph3CardsOverlay } from './ph3-cards';
import { StripeDividerOverlay } from './stripe-divider';

const COIL_CONFIG: HelixConfig = {
	turns: 3,
	height: 12,
	radius: 7.4,
	taper: 0,
	startAngle: 118,
	startUncurl: 1,
	reverse: true,
	radialThickness: 0.8,
	faceHeight: 1.35,
	segments: 400,
};

const EDGE_WIDTH = 2;

const CAMERA_CONFIG = {
	perspective: 0.4,
	distance: 9.7,
	elevation: 10,
	offsetY: -2.25,
	startRot: 16,
	lockAxis: true,
} as const;

export interface HelixConfig {
	turns: number;
	height: number;
	radius: number;
	taper: number;
	startAngle: number;
	startUncurl: number;
	reverse: boolean;
	radialThickness: number;
	faceHeight: number;
	segments: number;
}

interface HelixMeshData {
	outwardGeometry: THREE.BufferGeometry;
	otherFacesGeometry: THREE.BufferGeometry;
	outwardSampler: OutwardSurfaceSampler;
	staticEdgePositions: number[];
	rings: THREE.Vector3[][];
	quadNormals: THREE.Vector3[][];
	quadCenters: THREE.Vector3[][];
	segments: number;
}

function buildConicalHelixData(cfg: HelixConfig): HelixMeshData {
	const segments = Math.max(16, Math.round(cfg.segments));
	const {
		turns,
		height,
		radius,
		taper,
		startAngle,
		startUncurl,
		reverse,
		radialThickness,
		faceHeight,
	} = cfg;

	const topRadius = taper < 0 ? Math.max(0.15, radius * (1 + taper)) : radius;
	const bottomRadius =
		taper > 0 ? Math.max(0.15, radius * (1 - taper)) : radius;

	const startRad = (startAngle * Math.PI) / 180;
	const dir = reverse ? -1 : 1;
	const dTheta = dir * Math.PI * 2 * turns;
	const dr = bottomRadius - topRadius;
	const dy = -height;
	const halfA = radialThickness * 0.5;
	const halfB = faceHeight * 0.5;

	// Helper for the standard circular/tapered helix at parameter t in [0, 1]
	const evalHelixAtT = (t: number) => {
		const theta = startRad + dTheta * t;
		const cosT = Math.cos(theta);
		const sinT = Math.sin(theta);
		const r = topRadius + dr * t;
		const y = height * (0.5 - t);
		const center = new THREE.Vector3(r * cosT, y, r * sinT);
		const tangent = new THREE.Vector3(
			dr * cosT - r * dTheta * sinT,
			dy,
			dr * sinT + r * dTheta * cosT,
		).normalize();
		const radial = new THREE.Vector3(cosT, 0, sinT);
		const U = radial
			.clone()
			.addScaledVector(tangent, -radial.dot(tangent))
			.normalize();
		const V = new THREE.Vector3().crossVectors(tangent, U).normalize();
		return { center, tangent, U, V };
	};

	// Precompute smooth clothoid uncurl table for t in [0, tJoin] so the start edge
	// straightens outward to the left instead of curling back into -Z
	const uncurlAmt = THREE.MathUtils.clamp(startUncurl, 0, 1);
	const bendDeg = 10;
	const thetaJoinDeg = reverse ? 90 - bendDeg : 90 + bendDeg;
	const angleSpanDeg = reverse
		? startAngle - thetaJoinDeg
		: thetaJoinDeg - startAngle;
	const tJoin =
		uncurlAmt > 0.001 && angleSpanDeg > 2
			? THREE.MathUtils.clamp(angleSpanDeg / (360 * turns), 0, 0.25)
			: 0;

	interface CurveFrame {
		center: THREE.Vector3;
		tangent: THREE.Vector3;
		U: THREE.Vector3;
		V: THREE.Vector3;
	}

	const uncurlSamples = 120;
	const uncurlTable: CurveFrame[] = [];

	if (tJoin > 0) {
		const joinFrame = evalHelixAtT(tJoin);
		const rJoin = topRadius + dr * tJoin;
		const Ltotal = tJoin * Math.abs(dTheta) * rJoin;
		const Lbend = 3 * rJoin * ((bendDeg * Math.PI) / 180);
		const uBend = Math.min(1, Lbend / Math.max(0.001, Ltotal));
		const ds = Ltotal / uncurlSamples;

		const horizSpeed =
			Math.hypot(joinFrame.tangent.x, joinFrame.tangent.z) || 1;
		const psi0 = Math.atan2(joinFrame.tangent.z, joinFrame.tangent.x);
		const m0 = joinFrame.tangent.y / horizSpeed;

		const evalBendFactor = (u: number) =>
			u < uBend ? (1 - u / uBend) ** 2 : 0;
		const evalCurv = (u: number) =>
			(1 / rJoin) * (1 - uncurlAmt * (1 - evalBendFactor(u)));

		// Step backward from tJoin (u = 0) out to t = 0 (u = 1),
		// uncurling horizontally while preserving the helix's constant vertical rise (m0)
		const revFrames: CurveFrame[] = [joinFrame];
		const pos = joinFrame.center.clone();
		let psi = psi0;

		for (let i = 1; i <= uncurlSamples; i++) {
			const uMid = (i - 0.5) / uncurlSamples;
			const kMid = evalCurv(uMid);

			const psiMid = psi - dir * kMid * ds * 0.5;
			pos.x -= Math.cos(psiMid) * ds;
			pos.z -= Math.sin(psiMid) * ds;
			pos.y -= m0 * ds;
			psi -= dir * kMid * ds;

			const cosP = Math.cos(psi);
			const sinP = Math.sin(psi);
			const tangent = new THREE.Vector3(cosP, m0, sinP).normalize();
			const outwardHoriz = new THREE.Vector3(sinP * dir, 0, -cosP * dir);
			const U = outwardHoriz
				.clone()
				.addScaledVector(tangent, -outwardHoriz.dot(tangent))
				.normalize();
			const V = new THREE.Vector3().crossVectors(tangent, U).normalize();

			revFrames.push({ center: pos.clone(), tangent, U, V });
		}

		// Reverse so index 0 is t = 0 (outer straight start) and index uncurlSamples is t = tJoin
		for (let i = revFrames.length - 1; i >= 0; i--) {
			uncurlTable.push(revFrames[i]);
		}
	}

	const evalRawCurveAtT = (t: number): CurveFrame => {
		if (tJoin > 0 && t < tJoin) {
			const fIdx = (t / tJoin) * uncurlSamples;
			const i0 = Math.min(uncurlSamples - 1, Math.max(0, Math.floor(fIdx)));
			const frac = fIdx - i0;
			const a = uncurlTable[i0];
			const b = uncurlTable[i0 + 1];
			const center = a.center.clone().lerp(b.center, frac);
			const tangent = a.tangent.clone().lerp(b.tangent, frac).normalize();
			const U = a.U.clone().lerp(b.U, frac).normalize();
			const V = new THREE.Vector3().crossVectors(tangent, U).normalize();
			return { center, tangent, U, V };
		}
		return evalHelixAtT(t);
	};

	// Cross-section corner order per ring (right-handed T, U, V frame):
	// 0: outer (+a*U - b*V)
	// 1: outer (+a*U + b*V)
	// 2: inner (-a*U + b*V)
	// 3: inner (-a*U - b*V)
	const rings: THREE.Vector3[][] = [];
	const outwardMidPts: THREE.Vector3[] = [];
	const bounds = new THREE.Box3();

	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const frame = evalRawCurveAtT(t);

		const aU = frame.U.clone().multiplyScalar(halfA);
		const bV = frame.V.clone().multiplyScalar(halfB);
		outwardMidPts.push(frame.center.clone().add(aU));

		const ring = [
			frame.center.clone().add(aU).sub(bV),
			frame.center.clone().add(aU).add(bV),
			frame.center.clone().sub(aU).add(bV),
			frame.center.clone().sub(aU).sub(bV),
		];
		for (const pt of ring) bounds.expandByPoint(pt);
		rings.push(ring);
	}

	// Center vertically only so the spiral's true symmetry axis stays strictly on (x=0, z=0)
	const boxCenter = bounds.getCenter(new THREE.Vector3());
	for (const ring of rings) {
		for (const pt of ring) pt.y -= boxCenter.y;
	}

	// Build outward-face arc-length table for exact 1:1 ribbon artwork mapping
	const outwardArcTable = new Float64Array(segments + 1);
	for (let i = 1; i <= segments; i++) {
		outwardArcTable[i] =
			outwardArcTable[i - 1] + outwardMidPts[i].distanceTo(outwardMidPts[i - 1]);
	}
	const totalOutwardLength = outwardArcTable[segments];

	const outwardSampler: OutwardSurfaceSampler = {
		totalOutwardLength,
		sampleAtOutwardArc(s: number) {
			const clamped = THREE.MathUtils.clamp(s, 0, totalOutwardLength);
			let lo = 0;
			let hi = segments;
			while (lo < hi) {
				const mid = (lo + hi) >> 1;
				if (outwardArcTable[mid] < clamped) lo = mid + 1;
				else hi = mid;
			}
			const i1 = Math.max(1, lo);
			const i0 = i1 - 1;
			const span = outwardArcTable[i1] - outwardArcTable[i0] || 1;
			const frac = (clamped - outwardArcTable[i0]) / span;
			const t = (i0 + frac) / segments;
			const frame = evalRawCurveAtT(t);
			const center = frame.center.clone();
			center.y -= boxCenter.y;
			const upDir = frame.V.y >= 0 ? frame.V : frame.V.clone().negate();
			const rightDir = new THREE.Vector3()
				.crossVectors(upDir, frame.U)
				.normalize();
			return {
				center,
				tangent: frame.tangent,
				U: frame.U,
				upDir,
				forwardIsRight: frame.tangent.dot(rightDir) >= 0,
			};
		},
	};

	const totalSegments = rings.length - 1;

	const outwardPos: number[] = [];
	const otherPos: number[] = [];

	const pushTri = (
		target: number[],
		a: THREE.Vector3,
		b: THREE.Vector3,
		c: THREE.Vector3,
	) => {
		target.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
	};

	const quadNormals: THREE.Vector3[][] = [[], [], [], []];
	const quadCenters: THREE.Vector3[][] = [[], [], [], []];

	const edge1 = new THREE.Vector3();
	const edge2 = new THREE.Vector3();

	// 4 longitudinal faces:
	// f = 0: outward face (0 -> 1) -> BLACK
	// f = 1..3: top, inward, bottom -> WHITE
	for (let i = 0; i < totalSegments; i++) {
		const r0 = rings[i];
		const r1 = rings[i + 1];

		for (let f = 0; f < 4; f++) {
			const k0 = f;
			const k1 = (f + 1) & 3;
			const target = f === 0 ? outwardPos : otherPos;

			const v00 = r0[k0];
			const v01 = r0[k1];
			const v11 = r1[k1];
			const v10 = r1[k0];

			pushTri(target, v00, v01, v11);
			pushTri(target, v00, v11, v10);

			edge1.subVectors(v01, v00);
			edge2.subVectors(v10, v00);
			const normal = new THREE.Vector3().crossVectors(edge1, edge2).normalize();
			const center = new THREE.Vector3()
				.add(v00)
				.add(v01)
				.add(v11)
				.add(v10)
				.multiplyScalar(0.25);

			quadNormals[f].push(normal);
			quadCenters[f].push(center);
		}
	}

	// Start cap (t = 0, outward normal = -T) -> WHITE
	const startRing = rings[0];
	pushTri(otherPos, startRing[0], startRing[3], startRing[2]);
	pushTri(otherPos, startRing[0], startRing[2], startRing[1]);

	// End cap (t = 1, outward normal = +T) -> WHITE
	const endRing = rings[totalSegments];
	pushTri(otherPos, endRing[0], endRing[1], endRing[2]);
	pushTri(otherPos, endRing[0], endRing[2], endRing[3]);

	const outwardGeometry = new THREE.BufferGeometry();
	outwardGeometry.setAttribute(
		'position',
		new THREE.Float32BufferAttribute(outwardPos, 3),
	);
	outwardGeometry.computeVertexNormals();

	const otherFacesGeometry = new THREE.BufferGeometry();
	otherFacesGeometry.setAttribute(
		'position',
		new THREE.Float32BufferAttribute(otherPos, 3),
	);
	otherFacesGeometry.computeVertexNormals();

	// Static sharp edges: 4 longitudinal helical corners + 8 cap edges
	const staticEdgePositions: number[] = [];
	const pushEdge = (a: THREE.Vector3, b: THREE.Vector3) => {
		staticEdgePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
	};

	for (let i = 0; i < totalSegments; i++) {
		for (let c = 0; c < 4; c++) {
			pushEdge(rings[i][c], rings[i + 1][c]);
		}
	}
	for (let c = 0; c < 4; c++) {
		const next = (c + 1) & 3;
		pushEdge(startRing[c], startRing[next]);
		pushEdge(endRing[c], endRing[next]);
	}

	return {
		outwardGeometry,
		otherFacesGeometry,
		outwardSampler,
		staticEdgePositions,
		rings,
		quadNormals,
		quadCenters,
		segments: totalSegments,
	};
}

export function mountConicalHelix(canvas: HTMLCanvasElement): () => void {
	const getViewportSize = () => ({
		width: Math.max(1, canvas.clientWidth || window.innerWidth),
		height: Math.max(1, canvas.clientHeight || window.innerHeight),
	});

	const initialSize = getViewportSize();

	const renderer = new THREE.WebGLRenderer({
		canvas,
		antialias: true,
		alpha: false,
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(initialSize.width, initialSize.height, false);
	renderer.setClearColor(0xffffff, 1);

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0xffffff);

	const initialAspect = initialSize.width / initialSize.height;
	const camera = new THREE.PerspectiveCamera(66, initialAspect, 0.1, 100);

	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.dampingFactor = 0.06;
	controls.enableRotate = false;
	controls.enableZoom = false;
	controls.enablePan = false;
	controls.autoRotate = false;

	let needsRender = true;
	let disposed = false;
	let rafId: number | null = null;
	function scheduleFrame() {
		if (rafId === null && !disposed && !document.hidden) {
			rafId = requestAnimationFrame(animate);
		}
	}
	const requestRender = () => {
		needsRender = true;
		scheduleFrame();
	};
	let targetScrollAngle = 0;
	let currentScrollAngle = 0;
	const projVec = new THREE.Vector3();

	const REF_FOV_TAN = Math.tan((66 * Math.PI) / 360);
	const perspToFov = (strength: number) => 1 + strength * 84;

	const getResponsiveDist = (distance: number) =>
		camera.aspect < 1.15
			? distance * (1.15 / Math.max(0.5, camera.aspect))
			: distance;

	const applyAxisLock = (locked: boolean, polarAngle?: number) => {
		if (locked) {
			const phi = polarAngle ?? controls.getPolarAngle();
			controls.minPolarAngle = phi;
			controls.maxPolarAngle = phi;
		} else {
			controls.minPolarAngle = 0;
			controls.maxPolarAngle = Math.PI;
		}
	};

	const computeTopTwoRingsTargetY = (
		horiz: number,
		dy: number,
		az: number,
		halfViewHeight: number,
		offsetY: number,
	) => {
		const targetMidNdc = halfViewHeight > 0 ? offsetY / halfViewHeight : 0;
		const focusFrac = Math.min(1, 2 / Math.max(0.5, COIL_CONFIG.turns));
		const maxIdx = Math.max(
			1,
			Math.min(
				data.rings.length - 1,
				Math.round(focusFrac * (data.rings.length - 1)),
			),
		);
		let targetY = 0;
		for (let iter = 0; iter < 3; iter++) {
			camera.position.set(
				horiz * Math.sin(az),
				dy + targetY,
				horiz * Math.cos(az),
			);
			camera.lookAt(0, targetY, 0);
			camera.updateMatrixWorld();

			let minY = Infinity;
			let maxY = -Infinity;
			const step = Math.max(1, Math.floor(maxIdx / 80));
			for (let i = 0; i <= maxIdx; i += step) {
				for (const pt of data.rings[i]) {
					projVec.copy(pt).project(camera);
					if (projVec.y < minY) minY = projVec.y;
					if (projVec.y > maxY) maxY = projVec.y;
				}
			}
			for (const pt of data.rings[maxIdx]) {
				projVec.copy(pt).project(camera);
				if (projVec.y < minY) minY = projVec.y;
				if (projVec.y > maxY) maxY = projVec.y;
			}
			targetY += ((minY + maxY) * 0.5 - targetMidNdc) * halfViewHeight;
		}
		return targetY;
	};

	const setCameraSpherical = (
		distance: number,
		elevationDeg: number,
		perspectiveStrength: number,
		offsetY: number,
		azimuthRad?: number,
	) => {
		const fovDeg = perspToFov(perspectiveStrength);
		const fovTan = Math.tan((fovDeg * Math.PI) / 360);
		const halfViewHeight = getResponsiveDist(distance) * REF_FOV_TAN;
		// Dolly-zoom: adjust actual distance with FOV so apparent coil size stays constant
		const actualDist = halfViewHeight / fovTan;

		camera.fov = fovDeg;
		camera.near = Math.max(0.1, actualDist - 25);
		camera.far = actualDist + 40;
		camera.updateProjectionMatrix();

		const elevRad = (elevationDeg * Math.PI) / 180;
		const az =
			azimuthRad !== undefined
				? azimuthRad
				: Math.atan2(
						camera.position.x - controls.target.x,
						camera.position.z - controls.target.z,
					);
		const horiz = actualDist * Math.cos(elevRad);
		const dy = actualDist * Math.sin(elevRad);

		const baseAz = (CAMERA_CONFIG.startRot * Math.PI) / 180;
		const baseTargetY = computeTopTwoRingsTargetY(
			horiz,
			dy,
			baseAz,
			halfViewHeight,
			offsetY,
		);
		const pitchPerRad =
			COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));
		const targetY = baseTargetY - currentScrollAngle * pitchPerRad;

		controls.minPolarAngle = 0;
		controls.maxPolarAngle = Math.PI;
		controls.target.set(0, targetY, 0);
		camera.position.set(
			horiz * Math.sin(az),
			dy + targetY,
			horiz * Math.cos(az),
		);
		camera.lookAt(controls.target);
		controls.update();
		applyAxisLock(CAMERA_CONFIG.lockAxis, Math.PI * 0.5 - elevRad);
		requestRender();
	};

	const data: HelixMeshData = buildConicalHelixData(COIL_CONFIG);

	setCameraSpherical(
		CAMERA_CONFIG.distance,
		CAMERA_CONFIG.elevation,
		CAMERA_CONFIG.perspective,
		CAMERA_CONFIG.offsetY,
		(CAMERA_CONFIG.startRot * Math.PI) / 180,
	);

	const helixGroup = new THREE.Group();
	scene.add(helixGroup);

	// Solid faces with polygonOffset so black edges never z-fight
	const outwardMaterial = new THREE.MeshBasicMaterial({
		color: 0x000000,
		polygonOffset: true,
		polygonOffsetFactor: 2,
		polygonOffsetUnits: 2,
	});

	const otherFacesMaterial = new THREE.MeshBasicMaterial({
		color: 0xffffff,
		polygonOffset: true,
		polygonOffsetFactor: 2,
		polygonOffsetUnits: 2,
	});

	// Crisp constant-pixel-width black edges (hardware MSAA handles smoothing without slow alphaToCoverage resolve)
	const edgeMaterial = new LineMaterial({
		color: 0x000000,
		linewidth: EDGE_WIDTH,
		worldUnits: false,
		alphaToCoverage: false,
		depthTest: true,
		depthWrite: false,
	});
	edgeMaterial.resolution.set(initialSize.width, initialSize.height);

	const outwardMesh = new THREE.Mesh(data.outwardGeometry, outwardMaterial);
	const otherFacesMesh = new THREE.Mesh(
		data.otherFacesGeometry,
		otherFacesMaterial,
	);
	const staticEdgeGeo = new LineSegmentsGeometry();
	staticEdgeGeo.setPositions(data.staticEdgePositions);
	const staticEdges = new LineSegments2(staticEdgeGeo, edgeMaterial);
	staticEdges.renderOrder = 1;
	helixGroup.add(outwardMesh, otherFacesMesh, staticEdges);

	// HTML/CSS band rasterized onto the curved outward face with raycasted hover & click
	const bandSourceEl = document.getElementById('band-source');
	const bandStyleEl = document.getElementById('band-styles');
	const htmlRibbon =
		bandSourceEl instanceof HTMLElement
			? new HtmlRibbonRenderer(
					renderer,
					bandSourceEl,
					bandStyleEl instanceof HTMLStyleElement ? bandStyleEl : null,
					data.outwardSampler,
					COIL_CONFIG.radialThickness,
					COIL_CONFIG.faceHeight,
					requestRender,
				)
			: null;
	if (htmlRibbon) {
		helixGroup.add(htmlRibbon.group);
	}

	// Dot-matrix LED display for the headline (Figma 17:557) sliding in from the left as the banner retracts
	const headlineDotMatrix = new HeadlineDotMatrixOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(headlineDotMatrix.mesh);

	// Scroll hint bar (Figma 17:683) dropping out below the wordmark once the banner morph finishes
	const scrollHint = new ScrollHintOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(scrollHint.group);

	// Static white chevron arrows (Figma 17:635, PH2) immediately after PH1
	const ph2Arrows = new Ph2ArrowsOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
	);
	helixGroup.add(ph2Arrows.mesh);

	// Die-cut social stickers (Figma 17:635, PH2: Are.na, GitHub, X, LinkedIn) floating above the arrows
	const socialStickers = new SocialStickersOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(socialStickers.group);

	// Experience & Resume cards (Figma 18:837, PH3: Hack Club, Purdue Hackers, Resume) after PH2
	const ph3Cards = new Ph3CardsOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(ph3Cards.group);

	// Diagonal stripe divider (Figma 19:1053, DVD1) after PH3 with grab-and-fling momentum
	const stripeDivider = new StripeDividerOverlay(
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		requestRender,
	);
	helixGroup.add(stripeDivider.mesh);

	// Morphing white banner (Figma 14:434 -> 17:541) with shader-animated wordmark & dot color cycle
	const wordmarkWave = new WordmarkWaveOverlay(
		renderer,
		data.outwardSampler,
		COIL_CONFIG.radialThickness,
		COIL_CONFIG.faceHeight,
		(now) => headlineDotMatrix.start(now),
		(now) => scrollHint.start(now),
	);
	helixGroup.add(wordmarkWave.mesh);

	// Reusable pre-allocated buffer for dynamic silhouette edges (zero per-frame GPU allocations)
	const MAX_SIL_SEGMENTS = 128;
	const silPositions = new Float32Array(MAX_SIL_SEGMENTS * 6);
	const silGeo = new LineSegmentsGeometry();
	silGeo.setPositions(silPositions);
	silGeo.instanceCount = 0;
	const silBuffer = (
		silGeo.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute
	).data;
	const silhouetteEdges = new LineSegments2(silGeo, edgeMaterial);
	silhouetteEdges.renderOrder = 1;
	silhouetteEdges.frustumCulled = false;
	silhouetteEdges.visible = false;
	helixGroup.add(silhouetteEdges);

	let lastSilHash = -1;
	const lastSilCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
	const viewVec = new THREE.Vector3();

	const updateSilhouetteEdges = () => {
		const camPos = camera.position;
		if (camPos.distanceToSquared(lastSilCamPos) < 1e-8 && lastSilHash !== -1) {
			return;
		}
		lastSilCamPos.copy(camPos);

		let segCount = 0;
		let hash = 17;

		for (let f = 0; f < 4; f++) {
			const normals = data.quadNormals[f];
			const centers = data.quadCenters[f];
			const k0 = f;
			const k1 = (f + 1) & 3;

			viewVec.subVectors(camPos, centers[0]);
			let prevFront = viewVec.dot(normals[0]) > 0;

			for (let i = 1; i < data.segments; i++) {
				viewVec.subVectors(camPos, centers[i]);
				const currFront = viewVec.dot(normals[i]) > 0;
				if (currFront !== prevFront) {
					hash = (hash * 31 + (f << 12) + i) | 0;
					if (segCount < MAX_SIL_SEGMENTS) {
						const a = data.rings[i][k0];
						const b = data.rings[i][k1];
						const off = segCount * 6;
						silPositions[off] = a.x;
						silPositions[off + 1] = a.y;
						silPositions[off + 2] = a.z;
						silPositions[off + 3] = b.x;
						silPositions[off + 4] = b.y;
						silPositions[off + 5] = b.z;
						segCount++;
					}
				}
				prevFront = currFront;
			}
		}

		if (hash === lastSilHash) return;
		lastSilHash = hash;

		silGeo.instanceCount = segCount;
		silhouetteEdges.visible = segCount > 0;
		if (segCount > 0) {
			silBuffer.needsUpdate = true;
		}
	};

	const onResize = () => {
		const { width, height } = getViewportSize();
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(width, height, false);
		edgeMaterial.resolution.set(width, height);
		setCameraSpherical(
			CAMERA_CONFIG.distance,
			CAMERA_CONFIG.elevation,
			CAMERA_CONFIG.perspective,
			CAMERA_CONFIG.offsetY,
		);
		needsRender = true;
	};
	window.addEventListener('resize', onResize);
	const resizeObserver = new ResizeObserver(onResize);
	resizeObserver.observe(canvas);

	const Y_AXIS = new THREE.Vector3(0, 1, 0);
	const scrollOffset = new THREE.Vector3();
	const maxScrollAngle = Math.max(0, COIL_CONFIG.turns - 1) * Math.PI * 2;
	const scrollDirSign = COIL_CONFIG.reverse ? 1 : -1;
	const pitchPerRad =
		COIL_CONFIG.height / (Math.PI * 2 * Math.max(0.5, COIL_CONFIG.turns));

	const onWheel = (e: WheelEvent) => {
		e.preventDefault();
		let delta = e.deltaY;
		if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
		else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE)
			delta *= window.innerHeight;
		// Clamp between 0 (top 2 rings) and maxScrollAngle (bottom ring rises into frame)
		targetScrollAngle = THREE.MathUtils.clamp(
			targetScrollAngle + delta * 0.00375,
			0,
			maxScrollAngle,
		);
		scheduleFrame();
	};
	window.addEventListener('wheel', onWheel, { passive: false });

	const occluders: THREE.Object3D[] = [outwardMesh, otherFacesMesh];
	let pointerDownPos: { x: number; y: number } | null = null;
	let lastPointerPos: { x: number; y: number } | null = null;

	const cursorPillEl = document.getElementById('cursor-pill');
	const cursorBadgeEl =
		cursorPillEl?.querySelector<HTMLElement>('.cursor-pill-badge') ?? null;
	let activeCursorLabel: string | null = null;

	const updateCursorPill = (
		label: string | null,
		clientX: number,
		clientY: number,
	) => {
		if (!cursorPillEl || !cursorBadgeEl) return;
		if (label) {
			if (label !== activeCursorLabel) {
				cursorBadgeEl.textContent = label;
				activeCursorLabel = label;
			}
			const pad = 8;
			const pillW = cursorBadgeEl.offsetWidth || 106;
			const pillH = cursorBadgeEl.offsetHeight || 36;
			const x = Math.min(clientX + 14, Math.max(pad, window.innerWidth - pillW - pad));
			const y = Math.min(clientY + 16, Math.max(pad, window.innerHeight - pillH - pad));
			cursorPillEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			cursorPillEl.dataset.visible = 'true';
		} else if (activeCursorLabel !== null) {
			activeCursorLabel = null;
			cursorPillEl.dataset.visible = 'false';
		}
	};

	const onPointerDown = (e: PointerEvent) => {
		if (stripeDivider.handlePointerDown(e, canvas, camera, occluders)) {
			updateCursorPill(null, 0, 0);
			canvas.style.cursor = 'grabbing';
			pointerDownPos = null;
			return;
		}
		pointerDownPos = { x: e.clientX, y: e.clientY };
	};

	let pendingHover: { x: number; y: number } | null = null;
	const onPointerMove = (e: PointerEvent) => {
		if (stripeDivider.handlePointerDrag(e)) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			canvas.style.cursor = 'grabbing';
			return;
		}
		if (e.buttons === 0) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			pendingHover = lastPointerPos;
			if (activeCursorLabel !== null) {
				updateCursorPill(activeCursorLabel, e.clientX, e.clientY);
			}
			scheduleFrame();
		}
	};

	const onPointerUp = (e: PointerEvent) => {
		if (stripeDivider.handlePointerRelease(e.pointerId, canvas)) {
			lastPointerPos = { x: e.clientX, y: e.clientY };
			pendingHover = lastPointerPos;
			scheduleFrame();
			return;
		}
		if (!pointerDownPos) return;
		const dist = Math.hypot(
			e.clientX - pointerDownPos.x,
			e.clientY - pointerDownPos.y,
		);
		pointerDownPos = null;
		if (dist < 5) {
			if (
				!socialStickers.handleClick(
					e.clientX,
					e.clientY,
					canvas,
					camera,
					occluders,
				) &&
				!ph3Cards.handleClick(
					e.clientX,
					e.clientY,
					canvas,
					camera,
					occluders,
				)
			) {
				htmlRibbon?.handleClick(
					e.clientX,
					e.clientY,
					canvas,
					camera,
					occluders,
				);
			}
		}
	};

	const onPointerCancel = (e: PointerEvent) => {
		stripeDivider.handlePointerRelease(e.pointerId, canvas);
		pointerDownPos = null;
		canvas.style.cursor = '';
	};

	const onPointerLeave = () => {
		if (stripeDivider.isHeld) return;
		pendingHover = null;
		lastPointerPos = null;
		updateCursorPill(null, 0, 0);
		htmlRibbon?.handlePointerLeave();
		canvas.style.cursor = '';
	};

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerCancel);
	canvas.addEventListener('pointerleave', onPointerLeave);

	const frustum = new THREE.Frustum();
	const projScreenMatrix = new THREE.Matrix4();

	const onVisibilityChange = () => {
		if (document.hidden) {
			if (rafId !== null) cancelAnimationFrame(rafId);
			rafId = null;
			lastFrameTime = null;
		} else {
			requestRender();
		}
	};
	document.addEventListener('visibilitychange', onVisibilityChange);

	let lastFrameTime: number | null = null;
	let waveVisible = true;
	let resumeVisible = false;
	let stripesVisible = false;
	function animate(now: number) {
		rafId = null;
		const dt = lastFrameTime === null
			? 1 / 60
			: Math.min((now - lastFrameTime) / 1000, 0.05);
		lastFrameTime = now;
		const diff = targetScrollAngle - currentScrollAngle;
		if (Math.abs(diff) > 1e-6) {
			const step = Math.abs(diff) > 1e-4 ? diff * (1 - Math.pow(0.88, dt * 60)) : diff;
			currentScrollAngle += step;
			const dyScroll = -step * pitchPerRad;

			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * scrollDirSign);
			controls.target.y += dyScroll;
			camera.position.copy(controls.target).add(scrollOffset);
			camera.lookAt(controls.target);
			ph2Arrows.setScrollAngle(currentScrollAngle);
			ph3Cards.setScrollAngle(currentScrollAngle);
			if (lastPointerPos) {
				pendingHover = lastPointerPos;
			}
			needsRender = true;
		}

		if (controls.autoRotate) {
			controls.update(dt);
			needsRender = true;
		}

		if (needsRender) {
			camera.updateMatrixWorld();
			projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
			frustum.setFromProjectionMatrix(projScreenMatrix);
			waveVisible = frustum.intersectsObject(wordmarkWave.mesh);
			resumeVisible = frustum.intersectsObject(ph3Cards.resumeMesh);
			stripesVisible = frustum.intersectsObject(stripeDivider.mesh);
		}
		if (pendingHover && !stripeDivider.isHeld) {
			const hoverLabel =
				socialStickers.handlePointerMove(
					pendingHover.x,
					pendingHover.y,
					canvas,
					camera,
					occluders,
				) ??
				ph3Cards.handlePointerMove(
					pendingHover.x,
					pendingHover.y,
					canvas,
					camera,
					occluders,
				);
			const overlayHovered = hoverLabel !== null;
			const stripesHovered =
				!overlayHovered &&
				stripeDivider.handleHover(
					pendingHover.x,
					pendingHover.y,
					canvas,
					camera,
					occluders,
				);
			const ribbonHovered =
				!overlayHovered && !stripesHovered && htmlRibbon
					? htmlRibbon.handlePointerMove(
							pendingHover.x,
							pendingHover.y,
							canvas,
							camera,
							occluders,
						)
					: false;
			if (overlayHovered || stripesHovered) {
				htmlRibbon?.handlePointerLeave();
			}
			updateCursorPill(hoverLabel, pendingHover.x, pendingHover.y);
			canvas.style.cursor = stripesHovered
				? 'grab'
				: overlayHovered || ribbonHovered
					? 'pointer'
					: '';
			pendingHover = null;
		}
		if (wordmarkWave.update(now, waveVisible)) needsRender = true;
		if (headlineDotMatrix.update(now)) needsRender = true;
		if (scrollHint.update(now, waveVisible)) needsRender = true;
		if (ph3Cards.update(now, resumeVisible)) needsRender = true;
		if (stripeDivider.update(now, stripesVisible)) needsRender = true;

		if (needsRender) {
			needsRender = false;
			updateSilhouetteEdges();
			renderer.render(scene, camera);
		}
		if (
			controls.autoRotate ||
			Math.abs(targetScrollAngle - currentScrollAngle) > 1e-6 ||
			wordmarkWave.needsAnimation(waveVisible) ||
			headlineDotMatrix.isAnimating ||
			scrollHint.needsAnimation(waveVisible) ||
			ph3Cards.needsAnimation(resumeVisible) ||
			stripeDivider.needsAnimation(stripesVisible)
		) {
			scheduleFrame();
		} else {
			lastFrameTime = null;
		}
	}
	scheduleFrame();

	return () => {
		disposed = true;
		if (rafId !== null) cancelAnimationFrame(rafId);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		window.removeEventListener('wheel', onWheel);
		window.removeEventListener('resize', onResize);
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		updateCursorPill(null, 0, 0);
		resizeObserver.disconnect();
		controls.dispose();
		outwardMesh.geometry.dispose();
		otherFacesMesh.geometry.dispose();
		htmlRibbon?.dispose();
		wordmarkWave.dispose();
		headlineDotMatrix.dispose();
		scrollHint.dispose();
		ph2Arrows.dispose();
		socialStickers.dispose();
		ph3Cards.dispose();
		stripeDivider.dispose();
		staticEdges.geometry.dispose();
		silGeo.dispose();
		outwardMaterial.dispose();
		otherFacesMaterial.dispose();
		edgeMaterial.dispose();
		renderer.dispose();
	};
}
