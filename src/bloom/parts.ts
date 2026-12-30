import { FEELINGS, headingOf, isDraining, subheadingOf, type Contact, type Feeling, type Hangout, type Photo } from './data';
import { div, dragScroll, h, icon, text } from './ui';
import type { Phone } from './phone';

export function avatar(contact: Contact, diameter: number) {
	const el = h('span', { className: 'bl-avatar', style: `--d:${diameter}px;--fill:${contact.color}`, attrs: { 'aria-hidden': 'true' } },
		h('span', null, contact.initials));
	if (!contact.onBloom) el.append(h('img', { className: 'bl-avatar-badge', src: '/images/bloom/app/messages-badge.webp', alt: '' }));
	return el;
}

/** Your own photo, or an empty silhouette until you pick one. */
export function yourPhoto(photo: string | null, diameter: number) {
	return h('span', { className: 'bl-you', style: `--d:${diameter}px` },
		photo ? h('img', { src: photo, alt: 'Your photo' }) : icon('person', diameter * 0.5));
}

export const pill = (title: string, onclick: () => void, className = '') =>
	h('button', { className: `bl-pill bl-press ${className}`, onclick }, h('span', { className: 'bl-cap' }, title));

const tag = (title: string, className: string) => h('span', { className: `bl-tag ${className}` }, h('span', { className: 'bl-cap' }, title));
export const feelingTone = (feeling: Feeling) => (isDraining(feeling) ? 'is-draining' : 'is-good');

/** A hangout at a glance: who, how it felt, what it was. */
export function hangoutRow(hangout: Hangout, open: () => void, { lead = 'avatar', title = headingOf(hangout) }: { lead?: 'avatar' | 'photo' | 'none'; title?: string } = {}) {
	const feelings = FEELINGS.filter((f) => hangout.feelings.has(f));
	const face = lead === 'none' ? null
		: lead === 'photo' && hangout.photos.length ? h('img', { className: 'bl-row-photo', src: hangout.photos[0].thumb, alt: '' })
		: avatar(hangout.contact, 75);
	return h('button', { className: 'bl-row bl-press', onclick: open },
		face,
		div('bl-row-text',
			div('bl-row-tags', ...(feelings.length ? feelings.map((f) => tag(f, feelingTone(f))) : [tag('Needs Reflection', 'is-unanswered')])),
			text('bl-row-title', title),
			text('bl-row-detail', subheadingOf(hangout))),
		icon('chevronRight', 16, 'bl-row-chevron'));
}

/** The feelings as chips, any number at once. */
export function feelingChips(className: string, selected: Set<Feeling>, changed: () => void) {
	return div(className, ...FEELINGS.map((feeling) => {
		const chip = h('button', { className: `bl-chip bl-press ${feelingTone(feeling)}`, attrs: { 'aria-pressed': String(selected.has(feeling)) } },
			h('span', { className: 'bl-cap' }, feeling));
		chip.addEventListener('click', () => {
			if (!selected.delete(feeling)) selected.add(feeling);
			chip.setAttribute('aria-pressed', String(selected.has(feeling)));
			changed();
		});
		return chip;
	}));
}

/** A few lines of your own words, growing as you write. */
export function reflectionField(className: string, value: string, changed: (words: string) => void) {
	const area = h('textarea', {
		className: `bl-words ${className}`,
		value,
		placeholder: 'Add a few words about what stood out…',
		inputMode: 'none',
		spellcheck: false,
		attrs: { 'aria-label': 'Reflection' },
	});
	const fit = () => {
		area.style.height = '0';
		area.style.height = `${area.scrollHeight}px`;
	};
	area.addEventListener('input', () => {
		fit();
		changed(area.value);
	});
	requestAnimationFrame(fit);
	return area;
}

export function photoGrid(phone: Phone, photos: Photo[]) {
	return div('bl-photos', ...photos.map((photo, i) =>
		h('button', { className: 'bl-photo bl-press', attrs: { 'aria-label': `Photo ${i + 1} of ${photos.length}` }, onclick: () => showPhotos(phone, photos, i) },
			h('img', { src: photo.thumb, alt: '', loading: 'lazy', draggable: false }))));
}

/** Photos full size, one at a time. */
function showPhotos(phone: Phone, photos: Photo[], index: number) {
	phone.cover((close) => {
		const count = h('span', { className: 'bl-count' }, `${index + 1} of ${photos.length}`);
		const dots = div('bl-dots', ...photos.map(() => h('i', null)));
		const strip = div('bl-carousel', ...photos.map((photo) => {
			const img = h('img', { src: photo.full, alt: '', draggable: false });
			const page = div('', img);
			page.addEventListener('click', (e) => e.target === page && close());
			return page;
		}));
		const sync = () => {
			const at = Math.round(strip.scrollLeft / 393);
			count.textContent = `${at + 1} of ${photos.length}`;
			[...dots.children].forEach((dot, i) => dot.toggleAttribute('data-on', i === at));
		};
		strip.addEventListener('scroll', sync, { passive: true });
		dragScroll(strip, 'x', () => photos.map((_, i) => i * 393));
		requestAnimationFrame(() => {
			strip.scrollTo({ left: index * 393, behavior: 'instant' });
			sync();
		});
		return div('bl-viewer', strip,
			h('button', { className: 'bl-viewer-close bl-press', onclick: close, attrs: { 'aria-label': 'Close' } }, icon('close', 15)),
			count, photos.length > 1 && dots);
	});
}

/** A page that scrolls under the top of the screen, where it blurs away. */
export function scroller(className: string, ...children: (Node | null | false)[]) {
	const el = div(`bl-scroll ${className}`, ...children);
	const blur = div('bl-top-blur');
	el.addEventListener('scroll', () => blur.toggleAttribute('data-on', el.scrollTop > 2), { passive: true });
	dragScroll(el, 'y');
	return [el, blur] as const;
}
