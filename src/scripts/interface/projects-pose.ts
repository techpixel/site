import * as THREE from 'three';

/**
 * How the coil sits beside the All Projects list (Figma lLPGIMZ7pCCwwsWLF4vL7p 434:2748), which is a shot from /orbit:
 * the camera it was taken with (angles in degrees), and where the shot lies in the frame.
 */
const SHOT = {
	azimuth: -93.07,
	elevation: -25.73,
	roll: -43.23,
	distance: 40.11,
	target: { x: 1.32, y: -2.93, z: 1.75 },
	fov: 34.6,
	/** The window it was taken in, in CSS px. */
	width: 1502,
	height: 897,
} as const;
/** The way the camera looks at the coil from there, in degrees: dragged round from the shot's to where the coil's axis runs down to the right. */
const LOOK = { yaw: -69.83, pitch: 17.62, roll: -35.13 } as const;
/** The shot's place in the coil's box in the frame, which crops it. In the frame's px. */
const SHOT_IN_BOX = { left: -155.2, top: 0, width: 802.6 } as const;
const BOX_WIDTH = 369.414;
/** Nothing on the coil is further than this from its middle. */
const COIL_REACH = 12;
/** Seen from this many times as far off as in the shot, as large as there, so it is flatter. */
const FLATTEN = 3;
/** The coil's radius in the box, as a share of its width: its near side keeps up with the pointer dragging it. */
const DRAG_RADIUS = 0.42;
/** Let go, it glides on, losing most of its speed in this long. */
const GLIDE_SECONDS = 0.35;
/** Slower than this (radians a second), it has stopped. */
const GLIDE_STOPPED = 0.02;
/** Held still for this long before letting go, it stays where it is. */
const GLIDE_HOLD_MS = 80;

const { degToRad, lerp } = THREE.MathUtils;
const lerpLog = (a: number, b: number, t: number) => a * (b / a) ** t;
/** Half the height of a view, 1 unit away. */
const slope = (fov: number) => Math.tan(degToRad(fov) / 2);

/**
 * Takes the coil from where the site's camera sees it to its place beside the All Projects list, as a camera flying round
 * it would. That camera is `flying`; the site's own stays put, and the coil is moved the opposite way in front of it.
 */
export class ProjectsPose {
	/** Holds the coil. */
	readonly coil = new THREE.Group();
	/** Where the camera would be, for what is drawn from it: the wall behind the coil, which it is not drawn small with. */
	readonly flying = new THREE.PerspectiveCamera();
	private readonly aroundThere = new THREE.Euler(degToRad(LOOK.pitch), degToRad(LOOK.yaw), degToRad(LOOK.roll), 'YXZ');
	private readonly around = new THREE.Euler();
	private lastYaw = 0;
	/** The coil's middle in the shot, as its camera sees it. */
	private readonly shotMiddle: THREE.Vector3;
	private readonly turn = new THREE.Quaternion();
	private readonly middle = new THREE.Vector3();
	private readonly unit = new THREE.Vector3(1, 1, 1);
	private readonly place = new THREE.Matrix4();
	private readonly lens = new THREE.Matrix4();
	/** How far it has been dragged round from there, as the camera sees it. */
	private readonly dragged = new THREE.Quaternion();
	private readonly draggedNow = new THREE.Quaternion();
	private readonly dragStep = new THREE.Quaternion();
	private readonly dragAxis = new THREE.Vector3();
	/** Radians a second, down and across the screen. */
	private readonly speed = new THREE.Vector2();
	private lastDragAt = 0;
	private gliding = false;
	private posed = false;

	constructor() {
		this.coil.matrixAutoUpdate = false;
		const camera = new THREE.PerspectiveCamera();
		const { x, y, z } = SHOT.target;
		camera.position
			.setFromSphericalCoords(SHOT.distance, degToRad(90 - SHOT.elevation), degToRad(SHOT.azimuth))
			.add(new THREE.Vector3(x, y, z));
		camera.lookAt(x, y, z);
		camera.rotateZ(degToRad(SHOT.roll));
		camera.updateMatrixWorld();
		this.shotMiddle = new THREE.Vector3().applyMatrix4(camera.matrixWorldInverse);
	}

	/** Puts the coil back where it belongs. */
	reset() {
		if (!this.posed) return;
		this.posed = false;
		this.gliding = false;
		this.dragged.identity();
		this.coil.matrix.identity();
		this.coil.updateMatrixWorld(true);
	}

	/** Takes hold of the coil, stopping any glide. */
	grab() {
		this.gliding = false;
		this.speed.set(0, 0);
		this.lastDragAt = performance.now();
	}

	/** Turns the coil with a pointer that has moved this many px, over a box this wide. */
	drag(dx: number, dy: number, boxWidth: number) {
		const now = performance.now();
		const seconds = Math.max(1, now - this.lastDragAt) / 1000;
		this.lastDragAt = now;
		const radius = boxWidth * DRAG_RADIUS;
		this.spin(dy / radius, dx / radius);
		// Averaged a little, as single moves come unevenly.
		this.speed.lerp(new THREE.Vector2(dy / radius / seconds, dx / radius / seconds), 0.4);
	}

	letGo() {
		this.gliding = performance.now() - this.lastDragAt < GLIDE_HOLD_MS;
	}

	/** Steps the glide; true while there is one. */
	glide(seconds: number): boolean {
		if (!this.gliding) return false;
		this.spin(this.speed.x * seconds, this.speed.y * seconds);
		this.speed.multiplyScalar(Math.exp(-seconds / GLIDE_SECONDS));
		this.gliding = this.speed.length() > GLIDE_STOPPED;
		return true;
	}

	private spin(down: number, across: number) {
		const angle = Math.hypot(down, across);
		if (angle === 0) return;
		this.dragAxis.set(down / angle, across / angle, 0);
		this.dragged.premultiply(this.dragStep.setFromAxisAngle(this.dragAxis, angle)).normalize();
	}

	/**
	 * Places the coil `t` of the way (0-1) from its own place to the one in `box`, in CSS px in the `view`, and turned `turned`
	 * of the way. Returns how large the shot is drawn there, and the depth range that takes in the coil.
	 */
	update(camera: THREE.PerspectiveCamera, t: number, turned: number, box: DOMRect, view: { width: number; height: number }) {
		camera.updateMatrixWorld();
		const { turn, middle, around, flying, shotMiddle } = this;
		// The camera goes round the coil, up or down and over to its side, each at an even pace.
		around.setFromQuaternion(camera.quaternion, 'YXZ');
		let yaw = this.aroundThere.y - around.y;
		// The short way round to begin with, then on the same way however the camera moves meanwhile.
		yaw -= 2 * Math.PI * Math.round((yaw - (this.posed ? this.lastYaw : 0)) / (2 * Math.PI));
		this.lastYaw = yaw;
		this.posed = true;
		around.set(
			lerp(around.x, this.aroundThere.x, turned),
			around.y + yaw * turned,
			lerp(around.z, this.aroundThere.z, turned),
			'YXZ',
		);
		turn.setFromEuler(around).invert();
		// Going back to the spiral undoes the dragging along with the turn.
		turn.premultiply(this.draggedNow.identity().slerp(this.dragged, turned));

		middle.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse);
		const siteDepth = -middle.z;
		flying.fov = camera.fov;
		flying.aspect = camera.aspect;
		flying.quaternion.setFromEuler(around);
		flying.position.copy(middle).negate().applyQuaternion(flying.quaternion);
		middle.lerp(shotMiddle, t);
		middle.z += t * (FLATTEN - 1) * shotMiddle.z;
		const depth = -middle.z;

		// The shot is drawn smaller and off to the side as a flat picture would be, so its perspective stays its own.
		const frameScale = box.width / BOX_WIDTH;
		const shotScale = (SHOT_IN_BOX.width / SHOT.width) * frameScale;
		const focal = view.height / 2 / slope(camera.fov);
		const shotFocal = (SHOT.height / 2 / slope(SHOT.fov)) * shotScale;
		const scale = (lerpLog(focal / siteDepth, shotFocal / -shotMiddle.z, t) * depth) / focal;
		const shotX = box.left + SHOT_IN_BOX.left * frameScale + (SHOT.width / 2) * shotScale;
		const shotY = box.top + SHOT_IN_BOX.top * frameScale + (SHOT.height / 2) * shotScale;
		const shiftX = (t * (shotX - view.width / 2)) / focal;
		const shiftY = (t * (view.height / 2 - shotY)) / focal;
		this.lens.set(
			scale, 0, -shiftX, 0,
			0, scale, -shiftY, 0,
			0, 0, 1, 0,
			0, 0, 0, 1,
		);
		this.coil.matrix
			.copy(camera.matrixWorld)
			.multiply(this.lens)
			.multiply(this.place.compose(middle, turn, this.unit));
		this.coil.updateMatrixWorld(true);
		return { shotScale: lerp(1, shotScale, t), near: Math.max(0.1, depth - COIL_REACH), far: depth + COIL_REACH };
	}
}
