import { createDialKit, createDialRoot, type DialConfig } from 'dialkit/vanilla';
import 'dialkit/vanilla/styles.css';
import { mountConicalHelix } from './conical-helix';
import { bindOrbitKeys } from './orbit-keys';
import type { DotColors } from './curved-background';
import { ORBIT_LIMITS, type OrbitCamera, type OrbitSubject, type OrbitView } from './orbit-rig';

/** How often the panel follows a drag on the canvas. */
const PANEL_SYNC_MS = 80;
const { distance, fov, target } = ORBIT_LIMITS;
const round = (value: number) => Math.round(value * 100) / 100;

/** The panel's camera is flat, with the point looked at as three sliders. */
const toPanel = ({ azimuth, elevation, distance, fov, roll, target }: OrbitCamera) => ({
	azimuth: round(azimuth),
	elevation: round(elevation),
	distance: round(distance),
	fov: round(fov),
	roll: round(roll),
	panX: round(target.x),
	panY: round(target.y),
	panZ: round(target.z),
});
type PanelCamera = ReturnType<typeof toPanel>;
const fromPanel = ({ panX, panY, panZ, ...camera }: PanelCamera): OrbitCamera => ({
	...camera,
	target: { x: panX, y: panY, z: panZ },
});
const sameCamera = (a: PanelCamera, b: PanelCamera) =>
	(Object.keys(a) as (keyof PanelCamera)[]).every((key) => Math.abs(a[key] - b[key]) < 1e-6);

const COPY_RESULT_MS = 1400;
/** The legend's names for the copy keys, which say how a copy went for a moment. */
const copyLabel = (id: string) => {
	const el = document.getElementById(id);
	const name = el?.textContent ?? '';
	let timer = 0;
	return (result: string) => {
		if (!el) return;
		el.textContent = result;
		window.clearTimeout(timer);
		timer = window.setTimeout(() => (el.textContent = name), COPY_RESULT_MS);
	};
};
const copyLabels = { spiral: copyLabel('orbit-copy-spiral'), dots: copyLabel('orbit-copy-dots') };
const showCopyResult = (subject: keyof typeof copyLabels, result: string) => copyLabels[subject](result);

function mountPanel(view: OrbitView) {
	const home = toPanel(view.home);
	const config = {
		camera: {
			azimuth: [home.azimuth, -180, 180, 0.1],
			elevation: [home.elevation, -90, 90, 0.1],
			distance: [home.distance, distance.min, distance.max, 0.1],
			fov: [home.fov, fov.min, fov.max, 0.1],
			roll: [0, -180, 180, 0.1],
			panX: [0, -target, target, 0.05],
			panY: [0, -target, target, 0.05],
			panZ: [0, -target, target, 0.05],
			resetCamera: { type: 'action' },
		},
		spiral: {
			position: [0, 0, 1, 0.001],
			spin: [0, -180, 180, 0.1],
			tiltX: [0, -180, 180, 0.1],
			tiltZ: [0, -180, 180, 0.1],
			scale: [1, 0.2, 3, 0.01],
			spread: [0, -0.6, 3, 0.01],
			lineWidth: [2, 0.5, 8, 0.1],
			resetSpiral: { type: 'action' },
		},
		background: {
			dots: true,
			dotColors: {
				type: 'select',
				options: [
					{ value: 'auto', label: 'Auto' },
					{ value: 'custom', label: 'Custom' },
					{ value: 'all', label: 'All colors' },
				],
				default: 'auto',
			},
			dotColor: { type: 'color', default: '#eb8996', allowGradient: false },
			dotStrength: [1, 0, 15, 0.1],
			pageColor: { type: 'color', default: '#ffffff', allowGradient: false },
			transparent: false,
		},
		shot: {
			pauseAnimation: false,
			size: { type: 'select', options: ['1x', '2x', '4x'], default: '2x' },
			copySpiral: { type: 'action' },
			copyDots: { type: 'action' },
			downloadImage: { type: 'action' },
		},
	} satisfies DialConfig;

	createDialRoot({ position: 'top-right', theme: 'light' }).element.classList.add('orbit-panel');
	const dial = createDialKit('Orbit', config, {
		id: 'orbit',
		persist: true,
		onAction: (action) => {
			const name = action.split('.').at(-1);
			if (name === 'resetCamera') resetCamera();
			else if (name === 'resetSpiral') {
				dial.setValues({ spiral: { position: 0, spin: 0, tiltX: 0, tiltZ: 0, scale: 1, spread: 0, lineWidth: 2 } });
			} else if (name === 'copySpiral') void copyPng('spiral');
			else if (name === 'copyDots') void copyPng('dots');
			else if (name === 'downloadImage') void savePng();
		},
	});

	const resetCamera = () => dial.setValues({ camera: home });

	const capture = (subject: OrbitSubject) => view.capture(Number.parseInt(dial.getValues().shot.size, 10), subject);
	const copyPng = async (subject: 'spiral' | 'dots') => {
		try {
			// Handed over before it is drawn, as Safari only allows a copy straight from the key or click.
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': capture(subject) })]);
			showCopyResult(subject, 'Copied ✓');
		} catch (error) {
			console.error(error);
			showCopyResult(subject, 'Copy failed');
		}
	};
	const savePng = async () => {
		const image = await capture('shot');
		const link = document.createElement('a');
		link.href = URL.createObjectURL(image);
		link.download = `spiral-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
	};

	/** The camera as the panel last had it, so a value that only came from the canvas isn't sent back to it. */
	let shown: PanelCamera | null = null;
	const applied = { spiral: '', background: '' };
	dial.subscribe(({ camera, spiral, background, shot }) => {
		if (!shown || !sameCamera(camera, shown)) {
			shown = { ...camera };
			view.setCamera(fromPanel(camera));
		}
		const spiralKey = JSON.stringify(spiral);
		if (spiralKey !== applied.spiral) {
			applied.spiral = spiralKey;
			view.setSpiral(spiral);
		}
		const backgroundKey = JSON.stringify(background);
		if (backgroundKey !== applied.background) {
			applied.background = backgroundKey;
			view.setBackground({ ...background, dotColors: background.dotColors as DotColors });
			document.body.toggleAttribute('data-transparent', background.transparent);
		}
		view.setPaused(shot.pauseAnimation);
	});

	let syncTimer = 0;
	view.onCameraMove = () => {
		syncTimer ||= window.setTimeout(() => {
			syncTimer = 0;
			shown = toPanel(view.getCamera());
			dial.setValues({ camera: shown });
		}, PANEL_SYNC_MS);
	};

	bindOrbitKeys({
		nudgeCamera: (nudge) => view.nudgeCamera(nudge),
		slide: (by) => {
			const { position } = dial.getValues().spiral;
			dial.setValue('spiral.position', Math.min(1, Math.max(0, position + by)));
		},
		press: {
			KeyB: () => dial.setValue('background.dots', !dial.getValues().background.dots),
			Space: () => dial.setValue('shot.pauseAnimation', !dial.getValues().shot.pauseAnimation),
			KeyR: resetCamera,
			KeyC: () => void copyPng('spiral'),
			KeyV: () => void copyPng('dots'),
			KeyP: () => void savePng(),
			KeyH: () => document.body.toggleAttribute('data-panel-hidden'),
		},
	});
}

const canvas = document.getElementById('helix-canvas');
if (canvas instanceof HTMLCanvasElement) mountConicalHelix(canvas, mountPanel);
