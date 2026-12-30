import { driftingBlob } from './blob';
import {
	CIRCLE, headingOf, INVITEES, insightOn, inventedHangouts, LEO, LOGGED_MONTH, MONTHS, NORA, NUDGES, periodLabel, RANGES, spotOf, subheadingOf,
	TAG_IDEAS, weeksOf, type Contact, type Feeling, type Hangout, type Nudge, type Period, type Range,
} from './data';
import { CALENDAR_PROMPT } from './onboarding';
import { avatar, feelingChips, hangoutRow, photoGrid, pill, reflectionField, scroller, yourPhoto } from './parts';
import { field, type Phone } from './phone';
import { clamp, div, dragScroll, entrance, h, icon, morph, onFrames, pickPhoto, play, reducedMotion, spring, text } from './ui';

const TABS = [
	{ id: 'friends', title: 'Friends', icon: 'friends', on: 'friendsFill' },
	{ id: 'home', title: 'Home', icon: 'home', on: 'homeFill' },
	{ id: 'recaps', title: 'Recaps', icon: 'recaps', on: 'recapsFill' },
	{ id: 'profile', title: 'Profile', icon: 'profile', on: 'profileFill' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** The app once you're set up: four tabs under the floating bar. */
export function createTabs(phone: Phone, logOut: () => void): HTMLElement {
	phone.keyboard.onChange = null;
	const build: Record<Tab, () => HTMLElement> = {
		friends: () => friendsTab(phone),
		home: () => homeTab(phone),
		recaps: () => recapsTab(phone),
		profile: () => profileTab(phone, logOut),
	};
	const views = new Map<Tab, HTMLElement>();
	const holder = div('bl-tabs');
	const thumb = div('bl-tab-thumb');
	const buttons = TABS.map((tab) => h('button', { className: 'bl-tab', onclick: () => select(tab.id), attrs: { 'aria-label': tab.title } },
		icon(tab.icon, 24, 'is-off'), icon(tab.on, 24, 'is-on'), h('span', null, tab.title)));
	const select = (id: Tab) => {
		if (!views.has(id)) {
			const view = build[id]();
			views.set(id, view);
			holder.append(view);
		}
		for (const [tab, view] of views) view.hidden = tab !== id;
		const index = TABS.findIndex((tab) => tab.id === id);
		buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
		thumb.style.transform = `translateX(${index * 82.5}px)`;
	};
	select('home');
	return div('bl-main', holder, div('bl-foot-fade'), h('nav', { className: 'bl-tab-bar' }, thumb, ...buttons));
}

/** Redraws part of a page whenever the app's data changes, for as long as it's on screen. */
function live(phone: Phone, el: HTMLElement, draw: () => void) {
	draw();
	const stop = phone.store.subscribe(() => (el.isConnected ? draw() : stop()));
}
const heading = (title: string) => h('h3', { className: 'bl-section' }, title);

/* ---- Home ---- */

function homeTab(phone: Phone): HTMLElement {
	const { store } = phone;
	const greeting = h('h2', { className: 'bl-title' });
	const lead = text('bl-lead', 'Take a little time to tend to your relationships.');
	const recent = div('bl-recent');
	const friend = div('bl-friend');
	const recentTitle = heading('Recent');
	const backdrop = div('bl-backdrop is-home');
	const [page, blur] = scroller('bl-home', greeting, lead, recentTitle, recent, friend);

	const hour = new Date().getHours();
	live(phone, page, () => (greeting.textContent = `${hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening'}, ${store.name}`));

	/* The newest hangout, until you say how it felt; then the sighting; then your recent ones. */
	let shown = '';
	let settling = 0;
	const reflection = (hangout: Hangout) => {
		const picked = new Set<Feeling>();
		const extra = div('bl-extra');
		let words = '';
		const file = () => {
			hangout.feelings = picked;
			hangout.reflection = words.trim();
			store.changed();
		};
		const save = pill('Save', file, 'is-save');
		save.disabled = true;
		const card = div('bl-card is-reflection',
			div('bl-card-head', avatar(hangout.contact, 60), div('', text('bl-row-title', headingOf(hangout)), text('bl-row-detail', subheadingOf(hangout)))),
			text('bl-row-title', `How did your time with ${hangout.contact.firstName} feel?`),
			feelingChips('bl-chips', picked, () => {
				clearTimeout(settling);
				const wantsWords = picked.has('Something Else');
				if (wantsWords !== extra.childElementCount > 0) {
					morph(card, () => extra.replaceChildren(...(wantsWords ? [
						text('bl-row-title', 'What was it like?'),
						reflectionField('is-home', words, (now) => {
							words = now;
							save.disabled = !words.trim();
						}),
						save,
					] : [])));
				}
				// Two feelings is an answer; one waits a little in case another is coming.
				if (picked.size && !wantsWords) settling = window.setTimeout(file, picked.size >= 2 ? 700 : 1600);
			}),
			extra);
		return card;
	};
	const drawRecent = () => {
		const { hangouts: [newest], sightings: [sighting] } = store;
		const asking = newest.feelings.size ? null : newest;
		const seen = new Set<Contact>();
		const answered = store.hangouts.filter((hangout) => !seen.has(hangout.contact) && seen.add(hangout.contact));
		const key = asking || sighting
			? `${asking?.id}${asking && headingOf(asking)}|${sighting?.place}`
			: answered.map((a) => a.id + headingOf(a) + [...a.feelings]).join();
		if (key === shown) return;
		const first = !shown;
		shown = key;
		clearTimeout(settling);
		const change = () => {
			const cards: HTMLElement[] = [];
			if (asking) cards.push(reflection(asking));
			if (sighting) {
				const answer = (title: string, run: () => void, className: string) => pill(title, run, className);
				cards.push(div('bl-card is-sighting', avatar(sighting.contact, 60), div('',
					text('bl-row-title', `Did you meet with ${sighting.contact.name}?`),
					h('p', { className: 'bl-place' }, icon('pin', 14), sighting.place),
					text('bl-row-detail', sighting.when),
					div('bl-answers', answer('No', () => store.dismiss(sighting), 'is-outline'), answer('Yes, We Met', () => store.confirm(sighting), '')))));
			}
			if (!cards.length) {
				const strip = div('bl-strip', ...answered.map((hangout) => hangoutRow(hangout, () => openHangout(phone, hangout))));
				dragScroll(strip, 'x', () => answered.map((_, i) => i * 335));
				cards.push(strip);
			}
			recent.replaceChildren(...cards);
		};
		if (first) change();
		else morph(recent, change);
	};
	live(phone, page, drawRecent);

	/* The friends free in the range you're on. */
	let range: Range = 'today';
	let friendKey = '';
	let focused: Nudge | null = null;
	const drawFriend = () => {
		const key = store.settings.onBreak ? 'break' : `${range}${JSON.stringify(store.savedPlaces)}`;
		if (key === friendKey) return;
		friendKey = key;
		const nudges = NUDGES.filter((n) => n.free[range]);
		backdrop.replaceChildren(...nudges.map((n, i) => driftingBlob(n.contact, 259, [385, 314][i], [43, 111][i], i * 1.9)));
		if (store.settings.onBreak) {
			friend.replaceChildren(heading('See a Friend'), div('bl-card is-break', text('bl-row-title', 'You’re taking a break'),
				text('bl-row-detail', 'Friends can’t see you or when you’re free, so Bloom won’t suggest anyone. Turn it off in Profile whenever you’re ready.')));
			return;
		}
		const thumb = friend.querySelector('.bl-range-thumb') ?? div('bl-range-thumb');
		const at = RANGES.findIndex((r) => r.id === range);
		const tabs = div('bl-range', ...RANGES.map(({ id, title }) => h('button', {
			attrs: { 'aria-pressed': String(id === range) },
			onclick: () => {
				range = id;
				drawFriend();
			},
		}, h('span', { className: 'bl-cap' }, title), h('i', null, h('span', { className: 'bl-cap' }, String(NUDGES.filter((n) => n.free[id]).length))))));
		tabs.prepend(thumb);
		friend.replaceChildren(heading('See a Friend'), tabs, nudgeCarousel(nudges),
			pill('Send a Text', () => openThread(phone, (focused ?? nudges[0]).contact), 'is-send'));
		requestAnimationFrame(() => tabs.style.setProperty('--at', String(at)));
	};
	/** Cards laid end to end a few times over, so swiping past the last comes round to the first. */
	const nudgeCarousel = (nudges: readonly Nudge[]) => {
		const laps = nudges.length > 1 ? 41 : 1;
		const titles = store.nudgeTitles(nudges);
		const hasPlace = [...titles.values()].some((t) => t.place);
		const card = (nudge: Nudge) => {
			const { idea, place } = titles.get(nudge)!;
			return div('bl-nudge',
				h('p', { className: 'bl-row-title' }, idea[0].toUpperCase() + idea.slice(1), hasPlace && h('br', null), hasPlace && (place ?? ' ')),
				h('button', { className: 'bl-press', onclick: () => openFriend(phone, nudge.contact), attrs: { 'aria-label': nudge.contact.name } }, avatar(nudge.contact, 96.664)),
				text('bl-row-title', nudge.contact.name),
				text('bl-row-detail is-seen', store.seen(nudge)),
				text('bl-nudge-free', nudge.free[range]!));
		};
		const strip = div('bl-nudges', ...Array.from({ length: laps * nudges.length }, (_, i) => card(nudges[i % nudges.length])));
		focused = nudges[0];
		strip.addEventListener('scroll', () => (focused = nudges[Math.round(strip.scrollLeft / 303) % nudges.length] ?? nudges[0]), { passive: true });
		dragScroll(strip, 'x', () => Array.from(strip.children, (_, i) => i * 303));
		requestAnimationFrame(() => strip.scrollTo({ left: Math.floor(laps / 2) * nudges.length * 303, behavior: 'instant' }));
		strip.animate([{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'none' }], { duration: 350, easing: 'ease-out' });
		return strip;
	};
	live(phone, page, drawFriend);

	[greeting, lead, recentTitle, recent].forEach(entrance);
	entrance(friend, 7);
	return div('bl-view', backdrop, page, blur);
}

/* ---- Friends ---- */

function friendsTab(phone: Phone): HTMLElement {
	const dial = div('bl-dial');
	const invites = div('bl-card is-people');
	const none = text('bl-row-detail', 'No one by that name yet.');
	const invited = new Set<Contact>();
	const people = heading('People You Might Know');
	const drawPeople = (query = '') => {
		const matches = INVITEES.filter(({ contact }) => contact.name.toLowerCase().includes(query));
		if (query) matches.sort((a, b) => a.contact.name.localeCompare(b.contact.name));
		invites.replaceChildren(...matches.map(({ contact, mutual, andOthers, note }) => {
			const sent = invited.has(contact);
			return div('bl-person', avatar(contact, 46),
				div('', text('bl-row-title', contact.name), h('p', { className: 'bl-row-detail' }, note ?? 'Friends with ', mutual && h('strong', null, mutual), andOthers && ' and others')),
				h('button', {
					className: `bl-add bl-press ${sent ? 'is-sent' : ''}`,
					disabled: sent,
					attrs: { 'aria-label': sent ? `Invited ${contact.firstName}` : `Invite ${contact.firstName} to Bloom over Messages` },
					onclick: () => {
						invited.add(contact);
						drawPeople(query);
						openThread(phone, contact, 'hey — come join me on Bloom: https://bloom.app/join');
					},
				}, icon(sent ? 'clock' : 'plus', 17)));
		}));
		const circle = CIRCLE.filter((c) => c.name.toLowerCase().includes(query));
		drawDial(circle);
		people.hidden = invites.hidden = !matches.length;
		dial.hidden = !circle.length;
		none.hidden = !!(matches.length || circle.length);
	};

	/* Your circle turns on a dial: friends sit on a rim 478px across the middle, 118px apart at the top. */
	const RADIUS = 478;
	const ARC = RADIUS * Math.asin(118 / RADIUS);
	let circle: readonly Contact[] = [];
	const strip = div('bl-dial-strip');
	const bend = () => {
		const center = strip.scrollLeft;
		[...strip.children].forEach((item, i) => {
			const along = i * ARC - center;
			const angle = along / RADIUS;
			const el = item as HTMLElement;
			el.style.transform = `translate(${RADIUS * Math.sin(angle) - along}px, ${RADIUS * (1 - Math.cos(angle))}px)`;
			el.toggleAttribute('data-on', Math.abs(along) < ARC / 2);
			(el.lastElementChild as HTMLElement).style.opacity = String(clamp(2 - Math.abs(along) / ARC, 0, 1));
		});
	};
	strip.addEventListener('scroll', bend, { passive: true });
	const { glide } = dragScroll(strip, 'x', () => circle.map((_, i) => i * ARC));
	dial.append(strip);
	const drawDial = (next: readonly Contact[]) => {
		if (next.length === circle.length && next.every((c, i) => c === circle[i])) return;
		circle = next;
		strip.replaceChildren(...circle.map((contact, i) => h('button', {
			className: 'bl-dial-item bl-press',
			style: `margin-right:${i === circle.length - 1 ? 0 : ARC - 100}px`,
			attrs: { 'aria-label': contact.name },
			onclick: () => (Math.abs(i * ARC - strip.scrollLeft) < ARC / 2 ? openFriend(phone, contact) : glide(i * ARC)),
		}, avatar(contact, 100), h('span', null, contact.firstName))));
		requestAnimationFrame(() => {
			// It starts on Leo, second in the circle.
			strip.scrollLeft = Math.min(1, circle.length - 1) * ARC;
			bend();
		});
	};

	const invite = h('button', {
		className: 'bl-share bl-press',
		attrs: { 'aria-label': 'Share' },
		onclick: async () => {
			await navigator.clipboard?.writeText('I’m on Bloom, an app for spending more real time with friends.').catch(() => {});
			invite.replaceChildren(icon('check', 19));
			setTimeout(() => invite.replaceChildren(icon('share', 19)), 1400);
		},
	}, icon('share', 19));
	const search = field({ label: 'Search friends', placeholder: 'Search', onInput: (input) => drawPeople(input.value.trim().toLowerCase()) });
	const [page, blur] = scroller('bl-friends',
		div('bl-friends-head', h('h2', { className: 'bl-title is-tight' }, 'Your Friends'), invite),
		h('label', { className: 'bl-search is-tall' }, icon('search', 24), search),
		dial, people, invites, none);
	drawPeople();
	return div('bl-view', page, blur);
}

/** One friend: their face, your latest time together, and the photos from all of it. */
function openFriend(phone: Phone, contact: Contact) {
	const { store } = phone;
	phone.drawer(() => {
		const latest = div('bl-latest');
		const gallery = div('');
		const [page, blur] = scroller('bl-person-page',
			glowing(contact, 142.83, 206.5), h('h2', { className: 'bl-heading' }, contact.firstName), latest, gallery);
		live(phone, page, () => {
			const [newest] = store.with(contact);
			latest.replaceChildren(heading('Recent'),
				hangoutRow(newest, () => openHangout(phone, newest), { lead: 'photo', title: `${spotOf(newest)} at ${newest.startTime}` }),
				h('button', { className: 'bl-more', onclick: () => openHistory(phone, contact) }, 'See More'));
			const photos = new Map(store.with(contact).flatMap((hangout) => hangout.photos).map((photo) => [photo.id, photo]));
			const grid = photoGrid(phone, [...photos.values()]);
			grid.append(addPhoto(phone, newest));
			gallery.replaceChildren(heading('Photos'), grid);
		});
		return div('bl-view', page, blur);
	});
}

function glowing(contact: Contact, diameter: number, glow: number) {
	return div('bl-glowing', h('img', { className: 'bl-glow', src: '/images/bloom/app/meetup-glow.webp', alt: '', style: `width:${glow}px` }), avatar(contact, diameter));
}
const addPhoto = (phone: Phone, hangout: Hangout) => h('button', {
	className: 'bl-photo is-add bl-press',
	attrs: { 'aria-label': 'Add a Photo' },
	onclick: () => pickPhoto((url) => {
		hangout.photos = [...hangout.photos, { id: url, thumb: url, full: url }];
		phone.store.changed();
	}),
}, icon('plus', 24));

/** Every time you've spent with a friend, by month. */
function openHistory(phone: Phone, contact: Contact) {
	const { store } = phone;
	phone.drawer(() => {
		let month = LOGGED_MONTH;
		const past = new Map<string, Hangout[]>();
		const entries = div('bl-weeks');
		const label = h('span', null, month);
		const insight = h('p', { className: 'bl-row-detail' });
		const chooser = h('button', {
			className: 'bl-month',
			onclick: () => phone.menu(label, MONTHS, month, (next) => {
				month = next;
				label.textContent = next;
				void play(entries, { opacity: 0 }, { duration: 100 }).then(() => {
					draw();
					void play(entries, { opacity: [0, 1], transform: ['translateY(3px)', 'none'] }, { duration: 250, easing: 'ease-out' });
				});
			}),
		}, label, icon('chevronDown', 12));
		const [page, blur] = scroller('bl-history',
			div('bl-history-head', glowing(contact, 94.1, 136), div('', h('h2', { className: 'bl-heading' }, contact.name), insight)), chooser, entries);
		const draw = () => {
			if (month !== LOGGED_MONTH && !past.has(month)) past.set(month, inventedHangouts(contact, month));
			insight.replaceChildren(h('strong', null, 'Insight:'), ` ${insightOn(store.with(contact))}`);
			entries.replaceChildren(...weeksOf(past.get(month) ?? store.with(contact), month).flatMap((week) => [
				text('bl-week', week.label),
				...week.hangouts.map((hangout) => hangoutRow(hangout, () => openHangout(phone, hangout), { lead: 'none' })),
			]));
		};
		live(phone, page, draw);
		return div('bl-view is-titled', h('h2', { className: 'bl-heading bl-history-title' }, 'History'), page, blur);
	});
}

/* ---- One hangout ---- */

function openHangout(phone: Phone, hangout: Hangout) {
	const { store } = phone;
	phone.drawer(() => {
		const place = div('bl-hangout-place');
		const naming = div('bl-naming-slot');
		const photos = div('');
		let editing = false;

		const drawPlace = () => {
			const name = hangout.placeName;
			place.replaceChildren(icon('pin', 18), name
				? h('button', { className: 'bl-press', onclick: () => setEditing(true), attrs: { 'aria-label': `Rename ${name}` } }, name, icon('pencil', 14))
				: h('span', null, hangout.place));
		};
		const setEditing = (on: boolean) => {
			editing = on;
			morph(naming, drawNaming);
			if (on) naming.querySelector('input')?.focus({ preventScroll: true });
		};
		/** First a question; then, if you say yes, a name and some tags. */
		const drawNaming = () => {
			const offers = hangout.visits >= 3 && !hangout.placeName && !hangout.namingDismissed;
			if (!editing && !offers) return naming.replaceChildren();
			if (!editing) {
				const mark = (label: string, className: string, name: 'close' | 'check', run: () => void) =>
					h('button', { className: `bl-choice bl-press ${className}`, onclick: run, attrs: { 'aria-label': label } }, icon(name, 22));
				return naming.replaceChildren(div('bl-naming', h('p', null, `You’ve been here ${hangout.visits} times in the last month.`), h('p', { className: 'is-strong' }, 'Name this new location?'),
					div('', mark('Not now', '', 'close', () => {
						hangout.namingDismissed = true;
						morph(naming, drawNaming);
					}), mark('Name this place', 'is-yes', 'check', () => setEditing(true)))));
			}
			const tags = new Set(hangout.placeTags);
			const save = pill('Save', () => {
				phone.keyboard.hide();
				editing = false;
				store.namePlace(hangout.place, name.value.trim(), [...tags]);
				morph(naming, drawNaming);
			}, 'is-small');
			const name = field({ label: 'Place name', placeholder: 'Name', value: hangout.placeName ?? '', onInput: () => (save.disabled = !name.value.trim()) });
			save.disabled = !name.value.trim();
			naming.replaceChildren(div('bl-naming', name,
				div('bl-place-tags', ...TAG_IDEAS.map((tag) => {
					const button = h('button', { className: 'bl-place-tag bl-press', attrs: { 'aria-pressed': String(tags.has(tag)) } }, h('span', { className: 'bl-cap' }, tag));
					button.addEventListener('click', () => {
						if (!tags.delete(tag)) tags.add(tag);
						button.setAttribute('aria-pressed', String(tags.has(tag)));
					});
					return button;
				})),
				div('', hangout.placeName && pill('Cancel', () => setEditing(false), 'is-small is-outline'), save)));
		};

		const [page, blur] = scroller('bl-hangout',
			glowing(hangout.contact, 144.886, 209.5),
			h('h2', { className: 'bl-heading' }, `${hangout.startTime} with ${hangout.contact.firstName}`),
			place, naming, photos, h('hr', null),
			h('h3', { className: 'bl-section is-small' }, 'Reflection', h('span', null, ' (only you can see this)')),
			text('bl-row-detail', 'Our time together felt:'),
			feelingChips('bl-chips is-large', hangout.feelings, () => store.changed()),
			text('bl-row-detail', 'Notes'),
			reflectionField('is-notes', hangout.reflection, (words) => (hangout.reflection = words)));
		live(phone, page, () => {
			drawPlace();
			const grid = photoGrid(phone, hangout.photos);
			grid.append(addPhoto(phone, hangout));
			photos.replaceChildren(heading('Photos'), grid);
		});
		// The offer waits a beat, then opens up.
		setTimeout(() => page.isConnected && !editing && morph(naming, drawNaming), 550);
		return div('bl-view', page, blur);
	});
}

/* ---- Messages ---- */

/** A look-alike Messages thread. Nothing is sent, and nothing answers back. */
function openThread(phone: Phone, contact: Contact, draft = '') {
	phone.drawer((close) => {
		const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		const thread = div('bl-thread', h('p', { className: 'bl-thread-date' }, h('strong', null, 'Today '), time));
		const delivered = text('bl-delivered', 'Delivered');
		const send = h('button', { className: 'bl-send', attrs: { 'aria-label': 'Send' }, onclick: () => submit() }, icon('arrowUp', 18));
		const input = field({ label: 'Message', placeholder: 'iMessage', value: draft, onInput: () => sync(), onEnter: () => submit() });
		const sync = () => (send.disabled = !input.value.trim());
		const submit = () => {
			const words = input.value.trim();
			if (!words) return;
			thread.querySelector('.has-tail')?.classList.remove('has-tail');
			const bubble = text('bl-bubble has-tail', words);
			thread.append(bubble, delivered);
			void play(bubble, { opacity: [0, 1], transform: ['scale(0.7)', 'none'] }, spring(0.3, 0.8));
			input.value = '';
			input.dispatchEvent(new InputEvent('input', { bubbles: true }));
			thread.scrollTop = thread.scrollHeight;
		};
		sync();
		const composer = div('bl-composer', h('span', { className: 'bl-composer-plus' }, icon('plus', 18)), h('label', null, input, send));
		const view = div('bl-view bl-messages',
			div('bl-messages-head', h('button', { className: 'bl-glass is-back bl-press', onclick: close, attrs: { 'aria-label': 'Back to Messages' } }, icon('chevronLeft', 20)),
				avatar(contact, 34), h('span', null, contact.firstName, icon('chevronRight', 10))),
			thread, composer);
		input.addEventListener('focus', () => view.style.setProperty('--keyboard', '334px'));
		input.addEventListener('blur', () => view.style.removeProperty('--keyboard'));
		return view;
	}, { handle: false });
}

/* ---- Recaps ---- */

/** Each friend's bubble: where its middle is on the screen, how wide it is, and how often you met. */
const BUBBLES = [
	{ contact: NORA, tilt: -2, week: { x: 190, y: 285, d: 148, times: 3 }, month: { x: 252, y: 330, d: 156, times: 9 } },
	{ contact: LEO, tilt: 3, week: { x: 298, y: 214, d: 106, times: 2 }, month: { x: 121, y: 409, d: 122, times: 6 } },
];

function recapsTab(phone: Phone): HTMLElement {
	const { store } = phone;
	let period: Period = 'week';
	let weeksBack = 0;
	const title = h('span', null, 'Week');
	const dates = text('bl-lead', '');
	const cluster = div('bl-cluster');
	const highlights = div('bl-highlights');
	const chooser = h('button', {
		className: 'bl-title is-tight bl-period',
		onclick: () => phone.menu(chooser, ['Week', 'Month'], title.textContent!, (item) => {
			period = item === 'Week' ? 'week' : 'month';
			weeksBack = 0;
			title.textContent = item;
			draw();
		}),
	}, title, icon('chevronDown', 14));

	const bubbles = BUBBLES.map((bubble, i) => {
		const count = h('span', { className: 'bl-times', style: `--tilt:${bubble.tilt}deg` }, h('span', { className: 'bl-cap' }));
		const face = h('button', { className: 'bl-bubble-face bl-press', onclick: () => openFriend(phone, bubble.contact), attrs: { 'aria-label': bubble.contact.name } }, avatar(bubble.contact, 100));
		cluster.append(face);
		onFrames(face, 60, (now) => {
			const t = reducedMotion() ? 0 : now;
			face.style.translate = count.style.translate = `${1.6 * Math.sin(t * 0.5 + i)}px ${2 * Math.cos(t * 0.42 + i * 1.3)}px`;
		});
		return { bubble, face, count };
	});
	// The counts go on last, so no face covers one.
	cluster.append(...bubbles.map(({ count }) => count));
	const { duration, easing } = spring(0.55, 0.82);
	cluster.style.setProperty('--move', `${duration}ms ${easing}`);

	const drawHighlights = () => highlights.replaceChildren(heading('Highlights'),
		...store.hangouts.filter((hangout) => hangout.highlightIn.includes(period)).map((hangout) => hangoutRow(hangout, () => openHangout(phone, hangout))));
	const draw = () => {
		dates.textContent = periodLabel(period, weeksBack);
		cluster.style.height = `${period === 'week' ? 322 : 470}px`;
		for (const { bubble, face, count } of bubbles) {
			const { x, y, d, times } = bubble[period];
			const shown = period === 'week' ? Math.max(1, times - weeksBack) : times;
			face.style.cssText += `left:${x - d / 2}px;top:${y - 140 - d / 2}px;width:${d}px;height:${d}px;--d:${d}px`;
			count.style.left = `${x}px`;
			count.style.top = `${y - 140 + d / 2 + 8}px`;
			count.firstElementChild!.textContent = shown === 1 ? '1 time' : `${shown} times`;
		}
		drawHighlights();
	};

	const [page, blur] = scroller('bl-recaps', chooser, dates, cluster, highlights);
	draw();
	live(phone, page, drawHighlights);
	for (const [i, { face, count }] of bubbles.entries()) {
		for (const el of [face, count]) el.animate([{ opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1 }], { ...spring(0.44, 0.76), delay: 80 + i * 28, fill: 'backwards' });
	}
	// Pulling on past the end of a week goes to the one before it; pulling past the top comes back.
	let steppedAt = 0;
	page.addEventListener('wheel', (e) => {
		if (period !== 'week' || e.timeStamp - steppedAt < 900 || Math.abs(e.deltaY) < 24) return;
		const atEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
		const step = e.deltaY > 0 && atEnd ? 1 : e.deltaY < 0 && page.scrollTop <= 0 && weeksBack ? -1 : 0;
		if (!step) return;
		steppedAt = e.timeStamp;
		weeksBack += step;
		draw();
	}, { passive: true });

	return div('bl-view', div('bl-backdrop is-recaps', driftingBlob(NORA, 314, 322, 227, 0), driftingBlob(LEO, 314, 39, 364, 2.1)), page, blur);
}

/* ---- Profile ---- */

function profileTab(phone: Phone, logOut: () => void): HTMLElement {
	const { store } = phone;
	const label = (name: Parameters<typeof icon>[0], title: string, detail: string) => [
		h('span', { className: 'bl-round' }, icon(name, 20)), div('', text('bl-row-title', title), text('bl-row-detail', detail)),
	];
	type Setting = keyof typeof store.settings;
	const toggles: { row: HTMLElement; input: HTMLInputElement; key: Setting }[] = [];
	const toggle = (key: Setting, name: Parameters<typeof icon>[0], title: string, detail: string) => {
		const input = h('input', { type: 'checkbox', checked: store.settings[key], attrs: { role: 'switch' } });
		const row = h('label', { className: 'bl-setting' }, ...label(name, title, detail), input);
		input.addEventListener('change', () => {
			store.settings[key] = input.checked;
			store.changed();
		});
		toggles.push({ row, input, key });
		return row;
	};
	const calendar = (title: string, pitch: string, connectedAs: string, isConnected: () => boolean, set: (connected: boolean) => void) => {
		const button = pill('', () => {
			if (!isConnected()) return set(true);
			phone.confirm(button, `Disconnect ${title}?`, 'Disconnect', () => set(false));
		}, 'is-connect');
		const row = div('bl-setting is-calendar', ...label('calendar', title, pitch), button);
		live(phone, row, () => {
			button.classList.toggle('is-outline', isConnected());
			button.firstElementChild!.textContent = isConnected() ? 'Connected' : 'Connect';
			row.querySelector('.bl-row-detail')!.textContent = isConnected() ? connectedAs : pitch;
		});
		return row;
	};

	const portrait = div('bl-portrait');
	const name = h('h2', { className: 'bl-heading' });
	const takeBreak = toggle('onBreak', 'pin', 'Take a Break', '');
	const log = h('button', { className: 'bl-setting is-log-out', onclick: () => phone.confirm(log, 'Log out of Bloom?', 'Log Out', logOut) }, ...label('logOut', 'Log Out', 'Sign out of your account'));
	const [page, blur] = scroller('bl-profile',
		pill('Edit', () => editProfile(phone), 'is-edit'), portrait, name,
		heading('Notifications'),
		div('bl-card is-settings',
			toggle('push', 'bell', 'Push Notifications', 'Let Bloom reach you on this phone'),
			toggle('reminders', 'clock', 'Check-In Reminders', 'Gentle nudges when it’s been a while'),
			toggle('nearby', 'users', 'Friends Nearby', 'When someone you know is close by'),
			toggle('recaps', 'book', 'Weekly Recaps', 'Summarize your time together')),
		heading('Sharing'), div('bl-card is-settings', takeBreak),
		heading('Calendars'),
		div('bl-card is-settings',
			calendar('Google Calendar', 'Find times from your Google account', 'you@gmail.com · 2 calendars', () => store.googleCalendars > 0, (on) => {
				store.googleCalendars = on ? 2 : 0;
				store.changed();
			}),
			calendar('Apple Calendar', 'Find times from calendars on this iPhone', 'All calendars on this iPhone', () => store.appleCalendar, (on) => {
				const set = (connected: boolean) => {
					store.appleCalendar = connected;
					store.changed();
				};
				if (on) phone.ask(CALENDAR_PROMPT, set);
				else set(false);
			})),
		heading('Account'), div('bl-card is-settings', log),
		text('bl-footer', 'Bloom · Gentle relationship awareness'));
	live(phone, page, () => {
		portrait.replaceChildren(h('img', { className: 'bl-glow is-mint', src: '/images/bloom/app/profile-glow.webp', alt: '' }), yourPhoto(store.photo, 192));
		name.textContent = store.name;
		// Every kind of notification goes quiet with push itself.
		for (const { row, input, key } of toggles) {
			input.disabled = key !== 'push' && key !== 'onBreak' && !store.settings.push;
			row.toggleAttribute('data-off', input.disabled);
		}
		takeBreak.querySelector('.bl-row-detail')!.textContent = store.settings.onBreak
			? 'You’re on a break. Location sharing is off, friends can’t see you or when you’re free, and Bloom won’t log hangouts or nudge you until you turn this off.'
			: 'Turns off location sharing, so friends won’t see you or when you’re free. Bloom stops logging hangouts and nudging you until you’re back.';
	});
	return div('bl-view', page, blur);
}

/** Your name and photo as a draft: nothing changes until you save it. */
function editProfile(phone: Phone) {
	const { store } = phone;
	phone.drawer((close) => {
		let photo = store.photo;
		const preview = div('bl-edit-preview');
		const actions = div('bl-edit-actions');
		const save = h('button', {
			className: 'bl-glass bl-press',
			onclick: () => {
				store.name = input.value.trim();
				store.photo = photo;
				store.changed();
				close();
			},
		}, 'Save');
		const input = field({ label: 'Your name', placeholder: 'Your name', value: store.name, onInput: () => draw() });
		const draw = () => {
			const name = input.value.trim();
			save.disabled = !name || (name === store.name && photo === store.photo);
			preview.replaceChildren(yourPhoto(photo, 120), text('bl-section', name || ' '));
			const action = (title: string, run: () => void) => pill(title, run, 'is-action');
			actions.replaceChildren(action(photo ? 'Change Photo' : 'Choose Photo', () => pickPhoto((url) => {
				photo = url;
				draw();
			})), ...(photo ? [action('Remove Photo', () => {
				photo = null;
				draw();
			})] : []));
		};
		draw();
		return div('bl-view bl-edit',
			div('bl-edit-head', h('button', { className: 'bl-glass bl-press', onclick: close }, 'Cancel'), h('strong', null, 'Edit Profile'), save),
			preview, h('label', null, h('span', null, 'Name'), input), actions);
	});
}
