import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { DotColors } from './curved-background';

/** Where the camera is and how it looks. Angles are in degrees. */
export interface OrbitCamera {
	/** Round the coil, anticlockwise from above. */
	azimuth: number;
	/** Up from level: 90 looks straight down. */
	elevation: number;
	/** From the point it looks at, in the coil's units (its radius is 7.4). */
	distance: number;
	fov: number;
	roll: number;
	/** The point it looks at. */
	target: { x: number; y: number; z: number };
}

/** How the coil sits in front of the camera. Angles are in degrees. */
export interface OrbitSpiral {
	/** What part of the ribbon faces the site's camera, from its start (0) to its end (1). */
	position: number;
	/** Turns the coil on its axis, on top of `position`. */
	spin: number;
	tiltX: number;
	tiltZ: number;
	scale: number;
	/** How much further apart the turns are, as a share of their usual pitch; negative brings them together. */
	spread: number;
	/** Of the outlines, in CSS px. */
	lineWidth: number;
}

export interface OrbitBackground {
	dots: boolean;
	dotColors: DotColors;
	/** The dots' color when `dotColors` is `custom`. */
	dotColor: string;
	/** How strongly the dots show, as a share of the site's. */
	dotStrength: number;
	/** Behind the dots, or the whole background without them. */
	pageColor: string;
	/** Leaves the background out, which also turns the dots off. */
	transparent: boolean;
}

/** A small move of the camera from where it is. Angles are in degrees. */
export interface OrbitNudge {
	azimuth: number;
	elevation: number;
	roll: number;
	/** Closer (negative) or further, as a share of the distance. */
	zoom: number;
	/** Across the screen, as a share of the distance. */
	right: number;
	up: number;
}

/** What a picture is of: the shot as it stands, the spiral alone with nothing behind it, or the dots alone on their page. */
export type OrbitSubject = 'shot' | 'spiral' | 'dots';

/** What mountConicalHelix hands the /orbit page to work with. */
export interface OrbitView {
	/** The site's own opening view. */
	readonly home: OrbitCamera;
	getCamera(): OrbitCamera;
	setCamera(camera: OrbitCamera): void;
	nudgeCamera(nudge: OrbitNudge): void;
	/** Called as the camera is moved on the canvas or nudged, but not after setCamera. */
	onCameraMove: (() => void) | null;
	setSpiral(spiral: OrbitSpiral): void;
	setBackground(background: OrbitBackground): void;
	/** Holds every animation on the coil where it is. */
	setPaused(paused: boolean): void;
	/** A PNG from the current camera, `scale` image pixels to a CSS pixel. */
	capture(scale: number, subject: OrbitSubject): Promise<Blob>;
}

export const ORBIT_LIMITS = { distance: { min: 1, max: 90 }, fov: { min: 5, max: 120 }, target: 25 } as const;

/** The tilts the dot background is made for; past them its rows run out. */
const BACKDROP_ELEVATION = { min: -15, max: 25 } as const;

const { degToRad, radToDeg, clamp, euclideanModulo } = THREE.MathUtils;
/** The same angle between -180 and 180. */
const wrap = (degrees: number) => euclideanModulo(degrees + 180, 360) - 180;

/** The free camera of the /orbit page, and the rig that holds the coil so it can be tilted and scaled as a whole. */
export class OrbitRig {
	readonly home: OrbitCamera;
	/** Holds the coil. It turns about, and grows from, the point the site's camera looks at. */
	readonly coil = new THREE.Group();
	/** The camera the dot background is drawn for: it follows the real one round, but stays where the site's would be. */
	readonly backdropCamera: THREE.PerspectiveCamera;
	readonly backdropTarget: THREE.Vector3;
	onCameraMove: (() => void) | null = null;
	private readonly pivot: THREE.Vector3;
	private readonly center = new THREE.Vector3();
	private readonly offset = new THREE.Vector3();
	private roll = 0;
	private coilRadius = 0;
	private placing = false;
	private moving = false;

	/** Takes over from the site's camera, which must already be at its opening view. */
	constructor(
		private readonly camera: THREE.PerspectiveCamera,
		private readonly controls: OrbitControls,
		private readonly requestRender: () => void,
	) {
		this.pivot = controls.target.clone();
		this.backdropTarget = controls.target.clone();
		this.backdropCamera = camera.clone();

		controls.enableRotate = true;
		controls.enableZoom = true;
		controls.enablePan = true;
		controls.minPolarAngle = 0;
		controls.maxPolarAngle = Math.PI;
		controls.minDistance = ORBIT_LIMITS.distance.min;
		controls.maxDistance = ORBIT_LIMITS.distance.max;
		controls.cursor.copy(this.pivot);
		controls.maxTargetRadius = ORBIT_LIMITS.target;
		controls.addEventListener('change', this.onChange);

		this.setCoilReach(0);
		this.home = this.getCamera();
	}

	/** `reach`: how far from its middle the coil goes, before it is scaled. */
	setCoilReach(reach: number) {
		this.coilRadius = reach;
		this.syncClipping();
	}

	getCamera(): OrbitCamera {
		const { target } = this.controls;
		this.offset.subVectors(this.camera.position, target);
		const distance = this.offset.length();
		return {
			azimuth: radToDeg(Math.atan2(this.offset.x, this.offset.z)),
			elevation: radToDeg(Math.asin(clamp(this.offset.y / distance, -1, 1))),
			distance,
			fov: this.camera.fov,
			roll: this.roll,
			// From the pivot, so 0, 0, 0 is the site's own framing whatever the window's shape.
			target: { x: target.x - this.pivot.x, y: target.y - this.pivot.y, z: target.z - this.pivot.z },
		};
	}

	setCamera({ azimuth, elevation, distance, fov, roll, target }: OrbitCamera) {
		const { camera, controls } = this;
		// Straight up or down has no azimuth, so it stops a hair short.
		const polar = degToRad(90 - clamp(elevation, -89.99, 89.99));
		controls.target.set(target.x, target.y, target.z).add(this.pivot);
		camera.position.setFromSphericalCoords(distance, polar, degToRad(azimuth)).add(controls.target);
		camera.fov = fov;
		this.roll = roll;
		this.placing = true;
		controls.update();
		this.placing = false;
		this.finishCamera();
		this.requestRender();
	}

	nudgeCamera({ azimuth, elevation, roll, zoom, right, up }: OrbitNudge) {
		const from = this.getCamera();
		const { min, max } = ORBIT_LIMITS.distance;
		this.camera.updateMatrixWorld();
		const target = new THREE.Vector3(from.target.x, from.target.y, from.target.z)
			.addScaledVector(this.offset.setFromMatrixColumn(this.camera.matrixWorld, 0), right * from.distance)
			.addScaledVector(this.offset.setFromMatrixColumn(this.camera.matrixWorld, 1), up * from.distance)
			.clampLength(0, ORBIT_LIMITS.target);
		this.setCamera({
			azimuth: wrap(from.azimuth + azimuth),
			elevation: clamp(from.elevation + elevation, -90, 90),
			distance: clamp(from.distance * Math.exp(zoom), min, max),
			fov: from.fov,
			roll: wrap(from.roll + roll),
			target,
		});
		this.onCameraMove?.();
	}

	setCoil({ tiltX, tiltZ, scale }: Pick<OrbitSpiral, 'tiltX' | 'tiltZ' | 'scale'>) {
		this.coil.rotation.set(degToRad(tiltX), 0, degToRad(tiltZ));
		this.coil.scale.setScalar(scale);
		this.coil.position.copy(this.pivot).negate().multiplyScalar(scale).applyEuler(this.coil.rotation).add(this.pivot);
		this.coil.updateMatrixWorld(true);
		this.syncClipping();
		this.requestRender();
	}

	/** Lets a drag glide to a stop; true while the camera is moving. */
	update(): boolean {
		this.moving = false;
		// Sets `moving` through onChange.
		this.controls.update();
		this.finishCamera();
		return this.moving;
	}

	resize(aspect: number) {
		this.camera.aspect = aspect;
		this.backdropCamera.aspect = aspect;
		this.backdropCamera.updateProjectionMatrix();
		this.finishCamera();
	}

	private readonly onChange = () => {
		if (this.placing) return;
		this.moving = true;
		this.requestRender();
		this.onCameraMove?.();
	};

	/** What the controls don't do themselves. */
	private finishCamera() {
		// They only ever aim the camera upright.
		this.camera.lookAt(this.controls.target);
		this.camera.rotateZ(degToRad(this.roll));
		this.syncClipping();

		const { azimuth, elevation } = this.getCamera();
		const { home, backdropCamera, backdropTarget } = this;
		if (!home) return;
		const tilt = clamp(elevation, BACKDROP_ELEVATION.min, BACKDROP_ELEVATION.max);
		backdropCamera.position
			.setFromSphericalCoords(home.distance, degToRad(90 - tilt), degToRad(azimuth))
			.add(backdropTarget);
		backdropCamera.lookAt(backdropTarget);
	}

	/** Fits the depth range to the coil: the artwork lies so close to the ribbon that a loose one makes it flicker. */
	private syncClipping() {
		const { camera, coil } = this;
		const scale = coil.scale.x;
		const reach = this.coilRadius * scale;
		const away = camera.position.distanceTo(coil.localToWorld(this.center.set(0, 0, 0)));
		camera.near = Math.max(0.1, away - reach);
		camera.far = Math.max(camera.near + 1, away + reach);
		camera.updateProjectionMatrix();
	}
}
