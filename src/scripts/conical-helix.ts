import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { createDialKit, createDialRoot } from 'dialkit/vanilla';
import 'dialkit/vanilla/styles.css';

export interface HelixConfig {
	turns: number;
	height: number;
	radius: number;
	taper: number;
	startAngle: number;
	reverse: boolean;
	radialThickness: number;
	faceHeight: number;
	segments: number;
}

interface HelixMeshData {
	outwardGeometry: THREE.BufferGeometry;
	otherFacesGeometry: THREE.BufferGeometry;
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

	// Cross-section corner order per ring (right-handed T, U, V frame):
	// 0: outer (+a*U - b*V)
	// 1: outer (+a*U + b*V)
	// 2: inner (-a*U + b*V)
	// 3: inner (-a*U - b*V)
	const rings: THREE.Vector3[][] = [];
	const bounds = new THREE.Box3();

	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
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

		// Keep U radially horizontal (orthogonalized against tangent) so V has zero radial tilt
		// and the ribbon walls stay upright/vertical even when the radius tapers
		const radial = new THREE.Vector3(cosT, 0, sinT);
		const U = radial
			.clone()
			.addScaledVector(tangent, -radial.dot(tangent))
			.normalize();
		const V = new THREE.Vector3().crossVectors(tangent, U).normalize();

		const aU = U.clone().multiplyScalar(halfA);
		const bV = V.clone().multiplyScalar(halfB);

		const ring = [
			center.clone().add(aU).sub(bV),
			center.clone().add(aU).add(bV),
			center.clone().sub(aU).add(bV),
			center.clone().sub(aU).sub(bV),
		];
		for (const pt of ring) bounds.expandByPoint(pt);
		rings.push(ring);
	}

	// Center vertically only so the spiral's true symmetry axis stays strictly on (x=0, z=0)
	const boxCenter = bounds.getCenter(new THREE.Vector3());
	for (const ring of rings) {
		for (const pt of ring) pt.y -= boxCenter.y;
	}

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
	controls.enableRotate = true;
	controls.enableZoom = false;
	controls.enablePan = false;
	controls.autoRotate = false;

	// Mount DialKit controls as single source of truth
	const dialRoot = createDialRoot({
		position: 'top-right',
		defaultOpen: true,
		theme: 'light',
	});

	let lockAxis = true;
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
		lockAxis = locked;
		if (locked) {
			const phi = polarAngle ?? controls.getPolarAngle();
			controls.minPolarAngle = phi;
			controls.maxPolarAngle = phi;
		} else {
			controls.minPolarAngle = 0;
			controls.maxPolarAngle = Math.PI;
		}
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
		const targetY = -offsetY;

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
		applyAxisLock(lockAxis, Math.PI * 0.5 - elevRad);
	};

	const keepVerticallyCentered = (offsetY: number) => {
		const dist = camera.position.distanceTo(controls.target);
		const halfViewHeight = dist * Math.tan((camera.fov * Math.PI) / 360);
		const targetMidNdc = halfViewHeight > 0 ? offsetY / halfViewHeight : 0;

		for (let iter = 0; iter < 2; iter++) {
			camera.updateMatrixWorld();
			let minY = Infinity;
			let maxY = -Infinity;
			const step = Math.max(1, Math.floor(data.rings.length / 100));
			for (let i = 0; i < data.rings.length; i += step) {
				for (const pt of data.rings[i]) {
					projVec.copy(pt).project(camera);
					if (projVec.y < minY) minY = projVec.y;
					if (projVec.y > maxY) maxY = projVec.y;
				}
			}
			for (const pt of data.rings[data.rings.length - 1]) {
				projVec.copy(pt).project(camera);
				if (projVec.y < minY) minY = projVec.y;
				if (projVec.y > maxY) maxY = projVec.y;
			}

			const errNdc = (minY + maxY) * 0.5 - targetMidNdc;
			if (Math.abs(errNdc) < 0.0005) break;

			const shiftY = errNdc * halfViewHeight;
			controls.target.y += shiftY;
			camera.position.y += shiftY;
			camera.lookAt(controls.target);
		}
	};

	const dial = createDialKit(
		'Coil',
		{
			turns: [3.5, 0.5, 8, 0.5],
			height: [7.4, 0.2, 12, 0.05],
			radius: [6.95, 0.3, 12, 0.05],
			taper: [0.5, -0.8, 0.85, 0.02],
			startAngle: [140, -180, 180, 1],
			reverse: true,
			prism: {
				radialThickness: [0.22, 0.02, 0.8, 0.01],
				faceHeight: [0.9, 0.04, 1.6, 0.01],
				edgeWidth: [2, 0.5, 5, 0.1],
				segments: [400, 80, 800, 10],
			},
			camera: {
				perspective: [0.4, 0, 1, 0.01],
				distance: [9.2, 2, 24, 0.1],
				elevation: [10, -60, 80, 1],
				offsetY: [0, -4, 4, 0.05],
				startRot: [0, -180, 180, 1],
				lockAxis: true,
				autoRotate: false,
				resetCamera: { type: 'action', label: 'Reset Camera' },
			},
		},
		{
			onAction: (action) => {
				if (action === 'camera.resetCamera') {
					const v = dial.getValues();
					targetScrollAngle = 0;
					currentScrollAngle = 0;
					setCameraSpherical(
						v.camera.distance,
						v.camera.elevation,
						v.camera.perspective,
						v.camera.offsetY,
						(v.camera.startRot * Math.PI) / 180,
					);
				}
			},
		},
	);

	const init = dial.getValues();
	let data: HelixMeshData = buildConicalHelixData({
		turns: init.turns,
		height: init.height,
		radius: init.radius,
		taper: init.taper,
		startAngle: init.startAngle,
		reverse: init.reverse,
		radialThickness: init.prism.radialThickness,
		faceHeight: init.prism.faceHeight,
		segments: init.prism.segments,
	});

	lockAxis = init.camera.lockAxis;
	setCameraSpherical(
		init.camera.distance,
		init.camera.elevation,
		init.camera.perspective,
		init.camera.offsetY,
		(init.camera.startRot * Math.PI) / 180,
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

	// Crisp constant-pixel-width black edges
	const edgeMaterial = new LineMaterial({
		color: 0x000000,
		linewidth: init.prism.edgeWidth,
		worldUnits: false,
		alphaToCoverage: true,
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

	// Dynamic silhouette edges for smooth curved faces
	let silhouetteEdges: LineSegments2 | null = null;
	let lastSilKey = '';
	const viewVec = new THREE.Vector3();

	const rebuildHelix = (cfg: HelixConfig) => {
		const next = buildConicalHelixData(cfg);

		outwardMesh.geometry.dispose();
		outwardMesh.geometry = next.outwardGeometry;

		otherFacesMesh.geometry.dispose();
		otherFacesMesh.geometry = next.otherFacesGeometry;

		staticEdges.geometry.dispose();
		const nextEdgeGeo = new LineSegmentsGeometry();
		nextEdgeGeo.setPositions(next.staticEdgePositions);
		staticEdges.geometry = nextEdgeGeo;

		data = next;
		lastSilKey = '';
	};

	const updateSilhouetteEdges = () => {
		const camPos = camera.position;
		const positions: number[] = [];
		let key = '';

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
					key += `${f}:${i},`;
					const a = data.rings[i][k0];
					const b = data.rings[i][k1];
					positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
				}
				prevFront = currFront;
			}
		}

		if (key === lastSilKey) return;
		lastSilKey = key;

		if (silhouetteEdges) {
			helixGroup.remove(silhouetteEdges);
			silhouetteEdges.geometry.dispose();
			silhouetteEdges = null;
		}

		if (positions.length > 0) {
			const silGeo = new LineSegmentsGeometry();
			silGeo.setPositions(positions);
			silhouetteEdges = new LineSegments2(silGeo, edgeMaterial);
			silhouetteEdges.renderOrder = 1;
			helixGroup.add(silhouetteEdges);
		}
	};

	let lastGeomSig = '';
	let lastPersp = init.camera.perspective;
	let lastDist = init.camera.distance;
	let lastElev = init.camera.elevation;
	let lastOffsetY = init.camera.offsetY;
	let lastStartRot = init.camera.startRot;

	const unsubDial = dial.subscribe((v) => {
		const geomSig = [
			v.turns,
			v.height,
			v.radius,
			v.taper,
			v.startAngle,
			v.reverse,
			v.prism.radialThickness,
			v.prism.faceHeight,
			v.prism.segments,
		].join('|');

		const geomChanged = lastGeomSig !== '' && geomSig !== lastGeomSig;
		if (geomChanged) {
			rebuildHelix({
				turns: v.turns,
				height: v.height,
				radius: v.radius,
				taper: v.taper,
				startAngle: v.startAngle,
				reverse: v.reverse,
				radialThickness: v.prism.radialThickness,
				faceHeight: v.prism.faceHeight,
				segments: v.prism.segments,
			});
		}
		lastGeomSig = geomSig;

		edgeMaterial.linewidth = v.prism.edgeWidth;
		controls.autoRotate = v.camera.autoRotate;
		if (v.camera.lockAxis !== lockAxis) {
			applyAxisLock(v.camera.lockAxis);
		}

		const perspChanged = v.camera.perspective !== lastPersp;
		const distChanged = v.camera.distance !== lastDist;
		const elevChanged = v.camera.elevation !== lastElev;
		const offsetYChanged = v.camera.offsetY !== lastOffsetY;
		const rotChanged = v.camera.startRot !== lastStartRot;
		if (rotChanged) {
			targetScrollAngle = 0;
			currentScrollAngle = 0;
		}
		if (
			perspChanged ||
			distChanged ||
			elevChanged ||
			offsetYChanged ||
			rotChanged
		) {
			const offset = camera.position.clone().sub(controls.target);
			const currentElevDeg =
				(Math.asin(
					THREE.MathUtils.clamp(offset.y / (offset.length() || 1), -1, 1),
				) *
					180) /
				Math.PI;
			lastPersp = v.camera.perspective;
			lastDist = v.camera.distance;
			lastElev = v.camera.elevation;
			lastOffsetY = v.camera.offsetY;
			lastStartRot = v.camera.startRot;
			setCameraSpherical(
				lastDist,
				elevChanged ? lastElev : currentElevDeg,
				lastPersp,
				lastOffsetY,
				rotChanged ? (lastStartRot * Math.PI) / 180 : undefined,
			);
		}
	});

	const onResize = () => {
		const { width, height } = getViewportSize();
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(width, height, false);
		edgeMaterial.resolution.set(width, height);
		const offset = camera.position.clone().sub(controls.target);
		const currentElevDeg =
			(Math.asin(
				THREE.MathUtils.clamp(offset.y / (offset.length() || 1), -1, 1),
			) *
				180) /
			Math.PI;
		setCameraSpherical(lastDist, currentElevDeg, lastPersp, lastOffsetY);
	};
	window.addEventListener('resize', onResize);
	const resizeObserver = new ResizeObserver(onResize);
	resizeObserver.observe(canvas);

	const Y_AXIS = new THREE.Vector3(0, 1, 0);
	const scrollOffset = new THREE.Vector3();

	const onWheel = (e: WheelEvent) => {
		if (
			e.target instanceof Element &&
			e.target.closest('.dialkit-root')
		) {
			return;
		}
		e.preventDefault();
		let delta = e.deltaY;
		if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
		else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE)
			delta *= window.innerHeight;
		// Clamp at 0 so upward scrolling past the initial page-load angle is disallowed
		targetScrollAngle = Math.max(0, targetScrollAngle + delta * 0.00375);
	};
	window.addEventListener('wheel', onWheel, { passive: false });

	let rafId = 0;
	const animate = () => {
		rafId = requestAnimationFrame(animate);
		const diff = targetScrollAngle - currentScrollAngle;
		if (Math.abs(diff) > 1e-5) {
			const step = diff * 0.12;
			currentScrollAngle += step;
			const dirSign = dial.getValues().reverse ? 1 : -1;
			scrollOffset.subVectors(camera.position, controls.target);
			scrollOffset.applyAxisAngle(Y_AXIS, step * dirSign);
			camera.position.copy(controls.target).add(scrollOffset);
		} else if (diff !== 0) {
			currentScrollAngle = targetScrollAngle;
		}
		controls.update();
		keepVerticallyCentered(lastOffsetY);
		updateSilhouetteEdges();
		renderer.render(scene, camera);
	};
	animate();

	return () => {
		cancelAnimationFrame(rafId);
		window.removeEventListener('wheel', onWheel);
		window.removeEventListener('resize', onResize);
		resizeObserver.disconnect();
		unsubDial();
		dial.destroy();
		dialRoot.destroy();
		controls.dispose();
		outwardMesh.geometry.dispose();
		otherFacesMesh.geometry.dispose();
		staticEdges.geometry.dispose();
		if (silhouetteEdges) silhouetteEdges.geometry.dispose();
		outwardMaterial.dispose();
		otherFacesMaterial.dispose();
		edgeMaterial.dispose();
		renderer.dispose();
	};
}
