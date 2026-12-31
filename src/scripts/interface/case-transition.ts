import * as THREE from 'three';
import { CASE_STUDIES, caseAtPath, casePath, isCaseId, type CaseId } from '../../lib/case-studies';
import { createHorizonsMaskUniforms, HORIZONS_MOSAIC_MASK_GLSL, type HorizonsMaskUniforms } from '../horizons-mask';
import type { ProjectId } from './tooltip-content';

/** How long the change takes, each way. */
const CHANGE_MS = 480;
/** It sets off at once and settles softly, whichever way it goes. */
const easeOut = (t: number) => 1 - (1 - t) ** 2.2;
/**
 * What happens over which stretch of the change, 0 (the spiral) to 1 (the study). The mask's edge runs out over the screen
 * while the artwork fades out where it is; the study fades in through the mask as the artwork leaves, and is whole just
 * after the edge has passed the last corner.
 */
const SPREAD = [0, 0.87] as const;
const ART = [0, 0.43] as const;
const STUDY = [0.3, 1] as const;

const VERT = /* glsl */ `
void main() {
	gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}
`;
// Fades the canvas away where the mask is, so the case study lying behind it shows through.
const FRAG = /* glsl */ `
uniform float uStudyOpacity;
${HORIZONS_MOSAIC_MASK_GLSL}
void main() {
	if (horizonsMosaicMask(gl_FragCoord.xy) < 0.5) discard;
	gl_FragColor = vec4(0.0, 0.0, 0.0, uStudyOpacity);
}
`;

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Moving from the first frame, and a little quicker through the middle. The same both ways. */
const sweep = (t: number) => (t + smooth(t)) / 2;
const within = (at: number, [from, to]: readonly [number, number]) => THREE.MathUtils.clamp((at - from) / (to - from), 0, 1);

/**
 * Takes the home page into a project's case study and back. Nothing moves or changes size but the edge of the project's
 * mask, which spreads until its backdrop covers the screen; the study, lying behind the canvas, fades in through it. Going
 * back plays it the other way. Each study has its own URL, which the browser's back and forward buttons follow.
 *
 * A project with a link instead goes the same way into a plain view, and on to the link from there.
 */
export class CaseTransition {
	/** Drawn last, over everything else on the canvas. */
	readonly fade: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
	private readonly views = new Map<ProjectId, HTMLElement>();
	/** The project whose view is on screen, or on its way in or out. */
	private current: ProjectId | null = null;
	/** Where to go once the view covers the screen, if it isn't a study. */
	private link: string | null = null;
	private opening = false;
	/** How far the change is, 0 (the spiral) to 1 (the study). */
	private progress = 0;
	/** Where it last set off from, and how long ago; turned around midway, it eases on from there. */
	private from = 0;
	private elapsedMs = 0;
	private readonly homeTitle = document.title;

	constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly reducedMotion: boolean,
		private readonly hooks: {
			/** A study starts opening. */
			onOpen: () => void;
			/** One starts closing, so the canvas has to be drawn again. */
			onClose: () => void;
		},
	) {
		this.fade = new THREE.Mesh(
			new THREE.PlaneGeometry(1, 1),
			new THREE.ShaderMaterial({
				vertexShader: VERT,
				fragmentShader: FRAG,
				transparent: true,
				// Scales what is drawn, colour and alpha alike, by what is left of it.
				blending: THREE.CustomBlending,
				blendSrc: THREE.ZeroFactor,
				blendDst: THREE.OneMinusSrcAlphaFactor,
				depthTest: false,
				depthWrite: false,
				uniforms: { uStudyOpacity: { value: 0 }, ...createHorizonsMaskUniforms() },
			}),
		);
		this.fade.renderOrder = 1000;
		this.fade.frustumCulled = false;
		this.fade.visible = false;
		for (const view of document.querySelectorAll<HTMLElement>('[data-case-view]')) {
			this.views.set(view.dataset.caseView as ProjectId, view);
			view.addEventListener('click', this.onViewClick);
		}
		window.addEventListener('popstate', this.onPopState);
		window.addEventListener('pageshow', this.onPageShow);
	}

	/** The project whose study is on screen or on its way in or out. */
	get active() {
		return this.current;
	}

	/** Whether the study covers everything, so the canvas needs no drawing. */
	get covers() {
		return this.opening && this.progress === 1;
	}

	/** How far the mask of the project with this id has spread over the screen, 0-1. */
	spread(id: string) {
		return id === this.current ? sweep(within(this.progress, SPREAD)) : 0;
	}

	/** How opaque that project's artwork is. */
	artOpacity(id: string) {
		return id === this.current ? 1 - smooth(within(this.progress, ART)) : 1;
	}

	/** Lays a study out and loads what it shows first while its project is only hovered, so none of it holds up the change. */
	prepare(id: ProjectId) {
		const view = this.views.get(id);
		if (!view || this.current || !view.hidden) return;
		this.hideAll();
		view.dataset.shown = 'false';
		view.hidden = false;
		const hero = view.querySelector<HTMLImageElement>('.cs-hero');
		if (!hero) return;
		hero.loading = 'eager';
		hero.decode().catch(() => {});
	}

	/** Opens a project's study, as a new entry in the browser's history. */
	open(id: CaseId) {
		if (this.current) return;
		history.pushState(null, '', casePath(id));
		this.show(id);
	}

	/** Leaves the site for a project's link, once its view covers the screen. */
	openLink(id: ProjectId, url: string) {
		if (this.current) return;
		this.show(id, url);
	}

	/** Goes back to the spiral, through the browser's history so its buttons stay in step. */
	close() {
		if (!this.current || !this.opening) return;
		if (!this.link) {
			history.back();
			return;
		}
		window.stop();
		this.leave();
	}

	private show(id: ProjectId, link: string | null = null) {
		const view = this.views.get(id);
		if (!view) return;
		if (this.current !== id) this.hideAll(view);
		this.current = id;
		this.link = link;
		this.opening = true;
		this.setOff();
		view.hidden = false;
		view.dataset.shown = 'true';
		view.scrollTop = 0;
		view.focus({ preventScroll: true });
		if (isCaseId(id)) document.title = CASE_STUDIES[id].title;
		// The study takes the pointer and the wheel at once, though the canvas is still over it.
		this.canvas.style.pointerEvents = 'none';
		this.syncChrome();
		this.hooks.onOpen();
	}

	private leave() {
		if (!this.current || !this.opening) return;
		this.opening = false;
		this.link = null;
		this.setOff();
		document.title = this.homeTitle;
		this.canvas.style.visibility = '';
		this.syncChrome();
		this.hooks.onClose();
	}

	private setOff() {
		if (this.reducedMotion) this.progress = this.opening ? 1 : 0;
		this.from = this.progress;
		this.elapsedMs = 0;
	}

	private hideAll(except?: HTMLElement) {
		for (const view of this.views.values()) if (view !== except) view.hidden = true;
	}

	/** Steps the change; true while there is any. */
	update(seconds: number): boolean {
		if (!this.current) return false;
		const to = this.opening ? 1 : 0;
		const ms = CHANGE_MS * Math.abs(to - this.from);
		this.elapsedMs += seconds * 1000;
		this.progress = this.elapsedMs >= ms ? to : THREE.MathUtils.lerp(this.from, to, easeOut(this.elapsedMs / ms));
		if (this.progress === 0 && !this.opening) {
			this.hideAll();
			this.current = null;
			this.canvas.style.pointerEvents = '';
		}
		return true;
	}

	/** Once the frame with the view all in view is drawn: takes the see-through canvas off it, then loads the study's other
	 *  pictures or goes to the link. */
	settle() {
		this.canvas.style.visibility = 'hidden';
		if (this.link) {
			location.assign(this.link);
			return;
		}
		const view = this.current && this.views.get(this.current);
		if (!view) return;
		const load = () => {
			for (const image of view.querySelectorAll('img')) image.loading = 'eager';
		};
		if ('requestIdleCallback' in window) requestIdleCallback(load);
		else setTimeout(load, 300);
	}

	/** Fades the study in for this frame, through the mask of the portal it belongs to. */
	syncFade(portal: HorizonsMaskUniforms | null) {
		const opacity = smooth(within(this.progress, STUDY));
		this.fade.visible = portal !== null && opacity > 0;
		if (!portal) return;
		const { uniforms } = this.fade.material;
		Object.assign(uniforms, portal);
		uniforms.uStudyOpacity.value = opacity;
	}

	/** The nav, wordmark and tooltips fade out, and back in, along with the change (index.astro). */
	private syncChrome() {
		document.body.dataset.case = this.opening ? 'in' : 'out';
	}

	private readonly onPopState = () => {
		const id = caseAtPath(location.pathname);
		if (id) this.show(id);
		else this.leave();
	};

	/** Back from a link soon enough, the browser brings the page back just as it was left. Later, it loads afresh. */
	private readonly onPageShow = (event: PageTransitionEvent) => {
		if (event.persisted && this.link) this.leave();
	};

	private readonly onViewClick = (event: MouseEvent) => {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (!(event.target as Element).closest('.cs-back')) return;
		event.preventDefault();
		this.close();
	};

	dispose() {
		window.removeEventListener('popstate', this.onPopState);
		window.removeEventListener('pageshow', this.onPageShow);
		for (const view of this.views.values()) view.removeEventListener('click', this.onViewClick);
		this.hideAll();
		delete document.body.dataset.case;
		this.canvas.style.pointerEvents = '';
		this.canvas.style.visibility = '';
		this.fade.geometry.dispose();
		this.fade.material.dispose();
	}
}
