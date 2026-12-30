import type { OrbitNudge } from './orbit-rig';

type Move = keyof OrbitNudge | 'slide';

/** What each held key moves, and how fast: per second, in the nudge's own units. */
const HELD: Record<string, [move: Move, speed: number]> = {
	ArrowLeft: ['azimuth', -60],
	ArrowRight: ['azimuth', 60],
	ArrowUp: ['elevation', 45],
	ArrowDown: ['elevation', -45],
	KeyW: ['up', 0.4],
	KeyS: ['up', -0.4],
	KeyA: ['right', -0.4],
	KeyD: ['right', 0.4],
	Minus: ['zoom', 0.9],
	Equal: ['zoom', -0.9],
	KeyQ: ['roll', -45],
	KeyE: ['roll', 45],
	BracketLeft: ['slide', -0.12],
	BracketRight: ['slide', 0.12],
};
/** With Shift held, for lining a shot up. */
const FINE = 0.2;
/** How quickly a move gets up to speed and glides to a stop: two thirds of the way in this long. */
const GLIDE_S = 0.08;
/** Below this share of its speed a move has stopped. */
const STOPPED = 0.002;

interface OrbitKeyActions {
	nudgeCamera(nudge: OrbitNudge): void;
	/** Moves along the spiral by a share of its length. */
	slide(by: number): void;
	/** Done once as the key goes down, by its code. */
	press: Record<string, () => void>;
}

/** Runs the /orbit page's keys, and lights them up in its legend. */
export function bindOrbitKeys({ nudgeCamera, slide, press }: OrbitKeyActions) {
	const held = new Set<string>();
	/** How far up to speed each moving key is, 0-1. */
	const speeds = new Map<string, number>();
	let fine = false;
	let lastFrame: number | null = null;

	const light = (code: string, down: boolean) =>
		document.querySelector(`[data-key="${code}"]`)?.toggleAttribute('data-down', down);
	const setFine = (on: boolean) => {
		fine = on;
		light('Shift', on);
	};

	const step = (now: number) => {
		const dt = lastFrame === null ? 1 / 60 : Math.min((now - lastFrame) / 1000, 0.05);
		lastFrame = now;
		const moves: Record<Move, number> = { azimuth: 0, elevation: 0, roll: 0, zoom: 0, right: 0, up: 0, slide: 0 };
		for (const [code, speed] of speeds) {
			const goal = held.has(code) ? (fine ? FINE : 1) : 0;
			const next = goal + (speed - goal) * Math.exp(-dt / GLIDE_S);
			if (goal === 0 && next < STOPPED) {
				speeds.delete(code);
				continue;
			}
			speeds.set(code, next);
			const [move, perSecond] = HELD[code];
			moves[move] += next * perSecond * dt;
		}
		const { slide: along, ...nudge } = moves;
		if (along !== 0) slide(along);
		if (Object.values(nudge).some((by) => by !== 0)) nudgeCamera(nudge);
		if (speeds.size > 0) requestAnimationFrame(step);
		else lastFrame = null;
	};

	const release = (code: string) => {
		held.delete(code);
		light(code, false);
	};
	/** Keys let go of while the page isn't listening never say so. */
	const releaseAll = () => {
		for (const key of document.querySelectorAll('[data-key][data-down]')) key.removeAttribute('data-down');
		held.clear();
		setFine(false);
	};

	window.addEventListener('keydown', (event) => {
		const { code, target } = event;
		// macOS doesn't report other keys let go of while Command is down.
		if (event.metaKey || event.ctrlKey || event.altKey) return releaseAll();
		if (target instanceof Element) {
			if (target.closest('input, textarea, [contenteditable="true"]')) return;
			// The panel's own controls use these.
			if (target.closest('.orbit-panel') && (code.startsWith('Arrow') || code === 'Space')) return;
		}
		if (event.key === 'Shift') return setFine(true);
		const once = press[code];
		if (!once && !HELD[code]) return;
		event.preventDefault();
		light(code, true);
		if (once) {
			if (!event.repeat) once();
			return;
		}
		held.add(code);
		if (speeds.size === 0) requestAnimationFrame(step);
		if (!speeds.has(code)) speeds.set(code, 0);
	});
	window.addEventListener('keyup', (event) => {
		if (event.key === 'Shift') setFine(false);
		else release(event.code);
	});
	window.addEventListener('blur', releaseAll);
}
