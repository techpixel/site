import type { Store } from './data';
import { liquidGlass } from './glass';
import { div, h, icon, play, reducedMotion, scaleOf } from './ui';

const SHEET = { duration: 480, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' };

export interface AlertChoice {
	title: string;
	grants?: boolean;
	preferred?: boolean;
}
export interface Prompt {
	title: string;
	message: string;
	choices: AlertChoice[];
}

/** The screen everything is shown on, and what iOS itself puts over an app: drawers, alerts, menus and the keyboard. */
export class Phone {
	readonly screen = div('bl-screen');
	readonly keyboard = new Keyboard(this);
	/** What's over the app, the top one last, by how to close it. */
	private readonly overlays: (() => void)[] = [];

	constructor(readonly root: HTMLElement, readonly store: Store) {
		this.screen.append(this.keyboard.el);
		root.append(this.screen);
		// Wherever the focus is, and before the site hears it: only the drawer closes, not the page it's on.
		window.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape' || !this.overlays.length || !root.checkVisibility({ visibilityProperty: true })) return;
			e.stopImmediatePropagation();
			this.overlays.at(-1)!();
		}, { capture: true });
	}

	/** Swaps the whole app over to another view. */
	show(view: HTMLElement) {
		this.keyboard.hide();
		for (const old of this.screen.querySelectorAll<HTMLElement>(':scope > :not(.bl-keyboard)')) {
			old.inert = true;
			void play(old, { opacity: 0 }, { duration: 350, easing: 'ease-in-out' }).then(() => old.remove());
		}
		this.overlays.length = 0;
		this.screen.prepend(view);
	}

	private overlay(el: HTMLElement, leave: () => Promise<unknown>) {
		const before = document.activeElement as HTMLElement | null;
		let closed = false;
		const close = () => {
			if (closed) return;
			closed = true;
			this.overlays.splice(this.overlays.indexOf(close), 1);
			this.keyboard.hide();
			el.inert = true;
			void leave().then(() => el.remove());
			if (before?.isConnected) before.focus({ preventScroll: true });
		};
		this.overlays.push(close);
		this.keyboard.el.before(el);
		return close;
	}

	/** A page that slides up over the one you're on, and pulls or taps away. */
	drawer(build: (close: () => void) => HTMLElement, { handle = true } = {}) {
		const dim = h('button', { className: 'bl-dim', tabIndex: -1, attrs: { 'aria-label': 'Close' } });
		const stacked = this.screen.querySelectorAll('.bl-drawer').length;
		const sheet = h('div', { className: 'bl-drawer', tabIndex: -1, attrs: { role: 'dialog' }, style: `top:${stacked ? 69 : 59}px` });
		const layer = div('bl-layer', dim, sheet);
		const close = this.overlay(layer, () => {
			void play(dim, { opacity: 0 }, { duration: 300 });
			return play(sheet, { transform: 'translateY(100%)' }, { ...SHEET, duration: 380 });
		});
		sheet.append(build(close));
		if (handle) sheet.append(h('div', { className: 'bl-handle' }));
		dim.addEventListener('click', close);
		this.pullDown(sheet, close);
		sheet.focus({ preventScroll: true });
		void play(dim, { opacity: [0, 1] }, { duration: 300 });
		void play(sheet, { transform: ['translateY(100%)', 'none'] }, SHEET);
		return close;
	}

	/** Dragging a drawer down by its top edge closes it. */
	private pullDown(sheet: HTMLElement, close: () => void) {
		const grip = div('bl-grip');
		sheet.append(grip);
		grip.addEventListener('pointerdown', (down) => {
			grip.setPointerCapture(down.pointerId);
			const scale = scaleOf(sheet);
			let y = 0;
			let speed = 0;
			let last = down;
			const move = (e: PointerEvent) => {
				y = Math.max(0, (e.clientY - down.clientY) / scale);
				speed = (e.clientY - last.clientY) / scale / Math.max(1, e.timeStamp - last.timeStamp);
				last = e;
				sheet.style.transform = `translateY(${y}px)`;
			};
			const up = () => {
				grip.removeEventListener('pointermove', move);
				if (y > 120 || (y > 20 && speed > 0.6)) close();
				else if (y) void play(sheet, { transform: 'none' }, { duration: 350, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
			};
			grip.addEventListener('pointermove', move);
			grip.addEventListener('pointerup', up, { once: true });
			grip.addEventListener('pointercancel', up, { once: true });
		});
	}

	/** Covers the whole screen, for photos. */
	cover(build: (close: () => void) => HTMLElement) {
		const layer = h('div', { className: 'bl-layer', tabIndex: -1, attrs: { role: 'dialog' } });
		const close = this.overlay(layer, () => play(layer, { transform: 'translateY(100%)' }, { ...SHEET, duration: 380 }));
		layer.append(build(close));
		layer.focus({ preventScroll: true });
		void play(layer, { transform: ['translateY(100%)', 'none'] }, SHEET);
	}

	/** A stand-in for iOS's permission prompt. It wants an answer, so nothing else closes it. */
	ask({ title, message, choices }: Prompt, answer: (granted: boolean) => void) {
		const layer = div('bl-layer bl-prompt-layer');
		const box = h('div', { className: 'bl-prompt bl-liquid', attrs: { role: 'alertdialog', 'aria-label': title } },
			div('bl-prompt-text', h('strong', null, title), h('span', null, message)),
			...choices.map((choice) => h('button', {
				className: choice.preferred ? 'bl-prompt-choice is-preferred' : 'bl-prompt-choice',
				onclick: () => {
					layer.inert = true;
					void play(layer, { backgroundColor: 'rgb(0 0 0 / 0)' }, { duration: 240, easing: 'ease-out' });
					void play(box, { opacity: 0, transform: 'scale(0.92)' }, { duration: 240, easing: 'ease-out' }).then(() => layer.remove());
					answer(!!choice.grants);
				},
			}, choice.title)));
		layer.append(box);
		this.keyboard.el.before(layer);
		liquidGlass(box, 34);
		// The dimming and the glass fade apart: inside a fading layer, the glass would have nothing behind it to bend.
		void play(layer, { backgroundColor: ['rgb(0 0 0 / 0)', 'rgb(0 0 0 / 0.2)'] }, { duration: 220, easing: 'ease-out' });
		void play(box, { opacity: [0, 1], transform: ['scale(1.18)', 'none'] }, { duration: 220, easing: 'ease-out' });
	}

	/** A menu or a confirmation: glass, grown from the control that opened it. */
	private popup(className: string, anchor: HTMLElement, ...children: HTMLElement[]) {
		const dismiss = h('button', { className: 'bl-dismiss', tabIndex: -1, attrs: { 'aria-label': 'Close' } });
		const box = h('div', { className: `bl-popup ${className}`, tabIndex: -1 }, ...children);
		const layer = div('bl-layer', dismiss, box);
		const close = this.overlay(layer, () => play(box, { opacity: 0, transform: 'scale(0.8)' }, { duration: 180, easing: 'ease-out' }));
		dismiss.addEventListener('click', close);
		const scale = scaleOf(this.screen);
		const from = anchor.getBoundingClientRect();
		const on = this.screen.getBoundingClientRect();
		const at = { left: (from.left - on.left) / scale, top: (from.top - on.top) / scale, width: from.width / scale, height: from.height / scale };
		box.focus({ preventScroll: true });
		void play(box, { opacity: [0, 1], transform: ['scale(0.6)', 'none'] }, { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.1)' });
		return { box, at, close };
	}

	menu(anchor: HTMLElement, items: readonly string[], selected: string, pick: (item: string) => void) {
		const buttons = items.map((item) => h('button', { className: 'bl-menu-item', attrs: { 'aria-pressed': String(item === selected) } },
			h('span', { className: 'bl-menu-check' }, item === selected && icon('check', 14)), item));
		const { box, at, close } = this.popup('bl-menu', anchor, ...buttons);
		const left = Math.min(393 - 250 - 16, Math.max(20, at.left + (at.width > 250 ? (at.width - 250) / 2 : 0)));
		box.style.cssText += `left:${left}px;top:${Math.max(59, Math.min(at.top, 852 - box.offsetHeight - 20))}px`;
		buttons.forEach((button, i) => button.addEventListener('click', () => {
			close();
			if (items[i] !== selected) pick(items[i]);
		}));
		buttons[items.indexOf(selected)]?.scrollIntoView({ block: 'nearest' });
	}

	confirm(anchor: HTMLElement, title: string, action: string, run: () => void) {
		const button = h('button', { className: 'bl-confirm-action' }, action);
		const { box, at, close } = this.popup('bl-confirm', anchor, h('p', null, title), button);
		box.style.cssText += `left:${Math.min(393 - 240 - 12, Math.max(12, at.left + at.width / 2 - 120))}px;top:${Math.min(852 - 34 - box.offsetHeight, at.top + at.height + 10)}px`;
		button.addEventListener('click', () => {
			close();
			run();
		});
	}
}

const ROWS = {
	abc: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
	num: ['1234567890', '-/:;()$&@"', '.,?!’'],
};
type Layout = keyof typeof ROWS;

/**
 * The iPhone's keyboard, which some of onboarding's pages can only be left through ("Next"). A real keyboard types too. On a
 * phone it stands in for the phone's own, so what the app does around it stays the same.
 */
class Keyboard {
	readonly el = h('div', { className: 'bl-keyboard', attrs: { 'aria-hidden': 'true' } });
	private input: HTMLInputElement | HTMLTextAreaElement | null = null;
	private layout: Layout = 'abc';
	private shift = false;
	/** The code Messages has just received, offered over the keys. */
	private code: string | null = null;
	private codeTimer = 0;
	/** Called with the keyboard's height as it comes up, and 0 as it goes. */
	onChange: ((height: number) => void) | null = null;

	constructor(private readonly phone: Phone) {
		// Pressing a key mustn't take the cursor out of the field.
		this.el.addEventListener('pointerdown', (e) => {
			e.preventDefault();
			const key = (e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key;
			if (key) this.press(key);
		});
		this.el.addEventListener('mousedown', (e) => e.preventDefault());
		phone.screen.addEventListener('focusin', (e) => {
			const field = e.target;
			if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.type === 'checkbox') return;
			this.input = field;
			this.layout = field.dataset.keys === 'num' ? 'num' : 'abc';
			this.code = null;
			clearTimeout(this.codeTimer);
			if (this.takesCode) {
				this.codeTimer = window.setTimeout(() => {
					this.code = String(Math.floor(100000 + Math.random() * 900000));
					this.draw();
				}, 1200);
			}
			this.capitalise();
			this.toggle(true);
		});
		phone.screen.addEventListener('focusout', (e) => {
			if (e.target === this.input && !(e.relatedTarget instanceof HTMLInputElement)) this.toggle(false);
		});
		phone.screen.addEventListener('input', () => this.capitalise());
	}

	private get takesCode() {
		return this.input?.autocomplete === 'one-time-code';
	}

	hide() {
		if (this.input) leave(this.input);
	}

	private capitalise() {
		const shift = this.layout === 'abc' && this.input?.value === '' && this.input.autocapitalize !== 'none';
		if (shift === this.shift && this.el.childElementCount) return this.draw();
		this.shift = shift;
		this.draw();
	}

	private toggle(up: boolean) {
		const height = up ? (this.layout === 'num' && !this.takesCode ? 307 : 334) : 0;
		this.el.dataset.up = String(up);
		if (!up) this.input = null;
		this.onChange?.(height);
		// Keeps what's being typed in clear of it.
		for (const scroller of this.phone.screen.querySelectorAll<HTMLElement>('.bl-scroll')) {
			const holds = up && scroller.contains(this.input);
			scroller.style.setProperty('--keyboard', holds ? `${height}px` : '0px');
			if (!holds) continue;
			const scale = scaleOf(this.phone.screen);
			const below = (this.input!.getBoundingClientRect().bottom - this.phone.screen.getBoundingClientRect().top) / scale - (852 - height - 24);
			if (below > 0) scroller.scrollBy({ top: below, behavior: reducedMotion() ? 'auto' : 'smooth' });
		}
	}

	private press(key: string) {
		const { input } = this;
		if (!input) return;
		if (key === 'shift') this.shift = !this.shift;
		else if (key === 'layout') this.layout = this.layout === 'abc' ? 'num' : 'abc';
		else if (key === 'code') {
			const offer = this.el.querySelector<HTMLElement>('.is-code')!;
			input.value = '';
			this.type(this.code!);
			this.el.append(offer);
			offer.style.animation = 'none';
			offer.style.pointerEvents = 'none';
			void play(offer, { opacity: 0, transform: 'translateY(-6px)' }, { duration: 200, easing: 'ease-out' }).then(() => offer.remove());
			return;
		} else if (key === 'return') {
			if (input instanceof HTMLTextAreaElement) this.type('\n');
			else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
			return;
		} else if (key === 'delete') {
			const { selectionStart: start, selectionEnd: end } = input;
			if (start === null || end === null || end === 0) return;
			input.setRangeText('', start === end ? start - 1 : start, end, 'end');
			input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
			return;
		} else {
			this.shift = false;
			this.type(key);
			return;
		}
		this.draw();
	}

	private type(characters: string) {
		const { input } = this;
		if (!input) return;
		input.setRangeText(characters, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
		input.dispatchEvent(new InputEvent('input', { bubbles: true, data: characters, inputType: 'insertText' }));
		this.draw();
	}

	private draw() {
		const key = (name: string, className = '', content: Node | string = name) => h('span', { className: `bl-key ${className}`, attrs: { 'data-key': name } }, content);
		const [one, two, three] = ROWS[this.layout].map((row) => [...row].map((c) => key(this.shift ? c.toUpperCase() : c)));
		const { layout } = this;
		const done = this.input instanceof HTMLTextAreaElement ? 'return' : this.input?.enterKeyHint;
		this.el.dataset.layout = layout;
		this.el.toggleAttribute('data-bar', layout === 'abc' || this.takesCode);
		// Gone once it's been typed in.
		const offer = this.code && this.input?.value !== this.code
			? key('code', 'is-code', h('span', null, h('small', null, 'From Messages'), this.code))
			: '';
		this.el.replaceChildren(
			offer,
			div('bl-keys', ...one),
			div(`bl-keys ${layout === 'abc' ? 'is-inset' : ''}`, ...two),
			div('bl-keys is-third', layout === 'abc' ? key('shift', 'is-side', icon('shift', 22)) : h('span', { className: 'bl-key is-side is-small' }, '#+='),
				div('bl-keys', ...three), key('delete', 'is-side', icon('backspace', 24))),
			div('bl-keys', key('layout', 'is-mode', layout === 'abc' ? '123' : 'ABC'), key(' ', 'is-space', ''),
				key('return', `is-return ${done === 'done' ? 'is-blue' : ''}`, done === 'return' ? 'return' : icon(done === 'done' ? 'check' : 'next', 22))),
			div('bl-keys is-foot', icon('smile', 28), icon('mic', 28)),
		);
	}
}

/** Takes the cursor out of a field, keeping the focus in its drawer so Escape still closes that. */
function leave(input: HTMLElement) {
	input.blur();
	input.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
}

/** A text field on the phone's keyboard. */
export function field(props: { label: string; placeholder?: string; keys?: Layout; enter?: 'next' | 'done'; oneTimeCode?: boolean; className?: string; value?: string; onInput?: (input: HTMLInputElement) => void; onEnter?: () => void }) {
	const input = h('input', {
		className: props.className ?? '',
		type: 'text',
		value: props.value ?? '',
		placeholder: props.placeholder ?? '',
		autocomplete: props.oneTimeCode ? 'one-time-code' : 'off',
		spellcheck: false,
		enterKeyHint: props.enter ?? 'done',
		inputMode: 'none',
		attrs: { 'aria-label': props.label, 'data-keys': props.keys ?? 'abc' },
	});
	input.addEventListener('input', () => props.onInput?.(input));
	input.addEventListener('keydown', (e) => {
		if (e.key !== 'Enter' || e.isComposing) return;
		e.preventDefault();
		if (props.onEnter) props.onEnter();
		else leave(input);
	});
	return input;
}
