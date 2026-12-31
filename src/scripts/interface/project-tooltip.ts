import type { ProjectId } from './tooltip-content';
import { Tooltip, type Point, type Swap } from './tooltip';

/**
 * The preview turns like a tri-vision billboard: columns of three-sided prisms, one face per picture, in a wave that
 * runs the way the pointer went. Turned again mid-flip, every column carries on at once from wherever it is.
 */
const FLIP = {
	ms: 520,
	columnDelayMs: 8,
	easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
	retarget: { msPerFace: 370, minMs: 180, maxMs: 560, columnExtraMs: 12, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
} as const;
const FACES = 3;
const FACE_ANGLE = 360 / FACES;
const mod = (n: number, m: number) => ((n % m) + m) % m;

interface Turn {
	animation: Animation;
	from: number;
	to: number;
}

/** The tooltip of an open project: its name, preview and blurb (ProjectTooltip.astro). */
export class ProjectTooltip extends Tooltip<ProjectId> {
	private readonly media = this.surface.querySelector<HTMLElement>('.project-tooltip-media');
	private readonly texts = this.all('.tooltip-name, .tooltip-blurb');
	private readonly stills = this.all<HTMLImageElement>('.project-tooltip-still');
	private readonly prisms = this.all('.project-tooltip-prism');
	private readonly order = this.stills.map((still) => still.dataset.card);
	private turns: Turn[] = [];
	/** Faces the prisms have turned (or are turning) forward from their first, and the way they last went. */
	private step = 0;
	private direction = 1;
	/** The project pictured on each side of the prisms. */
	private readonly faces: (ProjectId | null)[] = Array.from({ length: FACES }, () => null);

	update(id: ProjectId | null, pointer: Point | null) {
		this.set(id, pointer);
	}

	private all<T extends HTMLElement>(selector: string) {
		return Array.from(this.surface.querySelectorAll<T>(selector));
	}

	protected change(id: ProjectId, previous: ProjectId | null): readonly Swap[] {
		for (const item of [...this.texts, ...this.stills]) item.hidden = item.dataset.card !== id;
		if (!previous) {
			this.endTurn();
			return [];
		}
		this.turnPreview(id, previous);
		const entering = this.texts.filter((text) => text.dataset.card === id);
		return this.texts.filter((text) => text.dataset.card === previous).map((text, i): Swap => [text, entering[i]]);
	}

	private turnPreview(id: ProjectId, previous: ProjectId) {
		const angles = this.turns.map(({ animation, from, to }) => {
			const progress = animation.effect?.getComputedTiming().progress;
			return typeof progress === 'number' ? from + (to - from) * progress : to;
		});
		const turning = angles.length > 0;
		this.endTurn();
		if (!turning) this.setFace(this.step, previous);
		let direction = this.order.indexOf(id) > this.order.indexOf(previous) ? 1 : -1;
		// Mid-flip the side being left still shows, so only turn back to it for the picture it already has; anything else
		// goes on the hidden third side.
		if (turning && direction !== this.direction && this.faces[mod(this.step + direction, FACES)] !== id) {
			direction = this.direction;
		}
		const startAngle = -this.step * FACE_ANGLE;
		this.step += direction;
		this.direction = direction;
		this.setFace(this.step, id);
		const to = -this.step * FACE_ANGLE;
		const turns = this.prisms.map((prism, column): Turn => {
			const order = direction > 0 ? column : this.prisms.length - 1 - column;
			const from = angles[column] ?? startAngle;
			const { retarget } = FLIP;
			const ms = (Math.abs(to - from) / FACE_ANGLE) * retarget.msPerFace;
			const animation = prism.animate(
				{ transform: [`rotateY(${from}deg)`, `rotateY(${to}deg)`] },
				turning
					? {
						duration: Math.max(retarget.minMs, Math.min(retarget.maxMs, ms)) + order * retarget.columnExtraMs,
						easing: retarget.easing,
						fill: 'both',
					}
					: { duration: FLIP.ms, delay: order * FLIP.columnDelayMs, easing: FLIP.easing, fill: 'both' },
			);
			return { animation, from, to };
		});
		this.turns = turns;
		if (this.media) this.media.dataset.flipping = 'true';
		void Promise.allSettled(turns.map(({ animation }) => animation.finished)).then(() => {
			if (this.turns === turns) this.endTurn();
		});
	}

	/** Puts the still picture back in place of the prisms. */
	private endTurn() {
		const { turns } = this;
		this.turns = [];
		if (this.media) delete this.media.dataset.flipping;
		for (const { animation } of turns) animation.cancel();
	}

	private setFace(step: number, id: ProjectId) {
		const face = mod(step, FACES);
		if (this.faces[face] === id) return;
		this.faces[face] = id;
		const src = this.stills.find((still) => still.dataset.card === id)?.src;
		if (!src) return;
		for (const prism of this.prisms) {
			const image = prism.children[face]?.querySelector('img');
			if (image) image.src = src;
		}
	}
}
