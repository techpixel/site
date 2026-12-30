import { createBlob, STAGE } from './blob';
import { CIRCLE } from './data';
import { avatar, pill } from './parts';
import { field, type Phone, type Prompt } from './phone';
import { div, h, icon, pickPhoto, play, reducedMotion, scaleOf, spring, swallowClick, text, wait } from './ui';
import { createWatercolor } from './watercolor';

const STEPS = ['welcome', 'phone', 'name', 'photo', 'contacts', 'location', 'photos', 'calendar', 'celebrate', 'friends'] as const;
type Step = (typeof STEPS)[number];
type Permission = 'contacts' | 'location' | 'photos';

const PERMISSIONS: Record<Permission, { title: string; body: string; prompt: Prompt }> = {
	contacts: {
		title: 'Contacts',
		body: 'Bloom uses sample contacts to find friends already on the app. This demo doesn’t read or upload your contacts.',
		prompt: {
			title: '“Bloom” Would Like to Access Your Contacts',
			message: 'Bloom uses your contacts to find friends already on the app.',
			choices: [{ title: 'Allow Full Access', grants: true, preferred: true }, { title: 'Select Contacts…', grants: true }, { title: 'Don’t Allow' }],
		},
	},
	location: {
		title: 'Background location',
		body: 'Location updates are scripted for this demo. The app doesn’t collect or send your location.',
		prompt: {
			title: 'Allow “Bloom” to use your location?',
			message: 'Bloom notices where you spend time so hangouts log themselves.',
			choices: [{ title: 'Allow While Using App', grants: true, preferred: true }, { title: 'Allow Once', grants: true }, { title: 'Don’t Allow' }],
		},
	},
	photos: {
		title: 'Photos',
		body: 'Photos are simulated in this demo. The app doesn’t access your photo library.',
		prompt: {
			title: '“Bloom” Would Like to Access Your Photos',
			message: 'Bloom arranges the photos from time you spend with friends.',
			choices: [{ title: 'Allow Full Access', grants: true, preferred: true }, { title: 'Limit Access…', grants: true }, { title: 'Don’t Allow' }],
		},
	},
};
export const CALENDAR_PROMPT: Prompt = {
	title: '“Bloom” Would Like Full Access to Your Calendar',
	message: 'Bloom checks when you’re busy so it can find times you and your friends are both free.',
	choices: [{ title: 'Allow Full Access', grants: true, preferred: true }, { title: 'Don’t Allow' }],
};

/** "(765) 555-0142", built up as you type. */
function formatNumber(value: string, previous: string) {
	let digits = value.replace(/\D/g, '').slice(0, 10);
	// Backspacing over a bracket or dash takes the digit before it.
	if (value.length < previous.length && digits === previous.replace(/\D/g, '')) digits = digits.slice(0, -1);
	if (!digits) return '';
	if (digits.length < 4) return `(${digits}`;
	if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
	return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export function createOnboarding(phone: Phone, done: () => void): HTMLElement {
	const { store } = phone;
	const blob = createBlob();
	const pages = div('bl-pages');
	const paper = createWatercolor();
	const band = h('img', { className: 'bl-band', src: '/images/bloom/app/friends-band.svg', alt: '' });
	const dots = div('bl-steps', ...STEPS.map(() => h('i', null)));
	const root = div('bl-onboarding', blob.canvas, pages, dots);

	let step: Step = 'welcome';
	let current: HTMLElement;
	let turning = false;
	let ready = false;
	let onCode = false;
	const answers = { phone: '', code: '', name: '' };
	const answered = new Set<Step>();
	const added = new Set<string>();

	/* ---- The blob ---- */

	/** Where the blob is for a step: one spring carries it from page to page. */
	const syncBlob = (to: Step, turningTo = false) => {
		const { place } = blob;
		// It joins the row of shapes on the last page, over the one it stands in for.
		blob.canvas.style.zIndex = to === 'friends' ? '1' : '';
		const numbered = answers.phone.length === 14 || onCode;
		blob.stage.target = {
			welcome: numbered ? STAGE.star : STAGE.seed, phone: numbered ? STAGE.star : STAGE.seed, name: STAGE.star, photo: STAGE.star,
			contacts: STAGE.person, location: STAGE.pin, photos: STAGE.photos, calendar: STAGE.calendar, celebrate: STAGE.filled, friends: STAGE.small,
		}[to];
		if (turningTo) return;
		blob.fill.target = to === 'welcome' || to === 'phone' ? 0 : to === 'name' ? Number(answers.name.trim() !== '') : 1;
		const small = to === 'friends';
		place.side.target = small ? 128.78 : 218;
		place.x.target = small ? 150.4 : 196.5;
		place.y.target = small ? 138.5 : 261.564;
		place.turn.target = small ? 48.48 : 0;
		place.pop.target = to === 'welcome' ? 0.2 : 1;
		place.opacity.target = to === 'welcome' || to === 'photo' || (to === 'celebrate' && store.photo) ? 0 : 1;
	};

	/* ---- Pages ---- */

	const refresh = () => {
		const page = build(step);
		current.replaceWith(page);
		current = page;
		syncBlob(step);
	};
	const prompted = (prompt: string, input: HTMLInputElement, caption = '') =>
		div('bl-ask', text('bl-ask-title', prompt), input, caption && text('bl-ask-caption', caption));

	const phonePage = () => {
		if (onCode) {
			return prompted('Enter your code.', field({
				label: 'Verification code', placeholder: '6-digit code', keys: 'num', enter: 'next', oneTimeCode: true, value: answers.code,
				onInput: (input) => {
					input.value = answers.code = input.value.replace(/\D/g, '').slice(0, 6);
					blob.pulse();
				},
				onEnter: forward,
			}), `Sent to ${answers.phone}`);
		}
		return prompted('We’ll need your number.', field({
			label: 'Phone number', placeholder: '(765) 555-0142', keys: 'num', enter: 'next', value: answers.phone,
			onInput: (input) => {
				input.value = answers.phone = formatNumber(input.value, answers.phone);
				blob.pulse();
				syncBlob(step);
			},
			onEnter: forward,
		}));
	};

	const photoPage = () => {
		const choose = () => pickPhoto((url) => {
			store.photo = url;
			refresh();
		});
		const face = store.photo
			? [h('img', { className: 'bl-glow is-mint', src: '/images/bloom/app/profile-glow.webp', alt: '' }), h('img', { className: 'bl-face', src: store.photo, alt: 'Your photo' })]
			: [h('span', { className: 'bl-face-empty' }, icon('plusThin', 30))];
		return [
			h('button', { className: 'bl-face-button bl-press', onclick: choose, attrs: { 'aria-label': 'Add a Photo' } }, ...face),
			div('bl-ask', text('bl-ask-title', 'Add a photo of you.'), text('bl-ask-caption', 'Friends see it on their dial and in their recaps.')),
			pill(store.photo ? 'Next' : 'Choose a Photo', store.photo ? forward : choose, store.photo ? 'is-placed' : 'is-placed is-quiet'),
			h('button', { className: 'bl-skip bl-press', onclick: () => turn('contacts') }, 'Skip'),
		];
	};

	const next = (enabled: boolean, title = 'Next') => {
		const button = pill(title, forward, enabled ? 'is-placed' : 'is-placed is-quiet');
		button.disabled = !enabled;
		return button;
	};
	const access = (title: string, body: string) => [text('bl-heading', 'Allow Access'), text('bl-access-title', title), text('bl-access-body', body)];

	const calendarPage = () => {
		const choice = (title: string, pitch: string, connected: boolean, detail: string, connect: () => void) => {
			const button = h('button', { className: 'bl-calendar bl-press', onclick: connect, disabled: connected },
				h('span', { className: 'bl-round' }, icon('calendar', 20)),
				div('', text('bl-row-title', title), text('bl-row-detail', connected ? detail : pitch)),
				connected ? icon('checkCircle', 20, 'is-connected') : icon('chevronRight', 14));
			return button;
		};
		return [
			div('bl-access is-calendar', ...access('Calendar', 'Bloom checks when you’re busy so it can find times you and your friends are both free. This demo doesn’t read your calendar.'),
				choice('Google Calendar', 'Find times from your Google account', store.googleCalendars > 0, 'you@gmail.com · 2 calendars', () => {
					store.googleCalendars = 2;
					answered.add('calendar');
					refresh();
				}),
				choice('Apple Calendar', 'Find times from calendars on this iPhone', store.appleCalendar, 'All calendars on this iPhone', () =>
					phone.ask(CALENDAR_PROMPT, (granted) => {
						store.appleCalendar = granted;
						answered.add('calendar');
						refresh();
					}))),
			next(answered.has('calendar')),
		];
	};

	const friendsPage = () => {
		const list = div('bl-find-list');
		const button = pill('', finish, 'is-placed');
		const search = field({ label: 'Search friends', placeholder: 'Search', onInput: () => draw() });
		const draw = () => {
			const query = search.value.trim().toLowerCase();
			const matches = CIRCLE.filter((friend) => friend.name.toLowerCase().includes(query));
			list.replaceChildren(...matches.map((friend) => {
				const isAdded = added.has(friend.name);
				const face = avatar(friend, 50);
				face.classList.add('is-light');
				face.append(h('span', { className: 'bl-bloom-badge' }, icon('mark', 9)));
				return div('bl-find-row', face, h('span', null, friend.name),
					h('button', {
						className: `bl-add bl-press`,
						attrs: { 'aria-label': friend.name, 'aria-pressed': String(isAdded) },
						onclick: () => {
							if (!added.delete(friend.name)) added.add(friend.name);
							draw();
						},
					}, icon(isAdded ? 'check' : 'plus', 17)));
			}), ...(matches.length ? [] : [text('bl-row-detail', 'No one by that name yet.')]));
			const enough = added.size >= 2;
			button.disabled = !enough;
			button.classList.toggle('is-quiet', !enough);
			button.firstElementChild!.textContent = enough ? 'Continue' : 'Add 2 Friends';
		};
		draw();
		return [
			div('bl-find', h('h2', null, 'Find your friends'), text('bl-find-body', 'Add at least two friends to get started. Search for anyone you know.'),
				h('label', { className: 'bl-search' }, icon('search', 24), search), list),
			button,
		];
	};

	const build = (which: Step): HTMLElement => {
		const page = div(`bl-page is-${which}`);
		switch (which) {
			case 'welcome':
				page.append(paper, h('span', { className: 'bl-mark' }, icon('mark', 150)), h('img', { className: 'bl-wordmark', src: '/images/bloom/app/wordmark.webp', alt: 'bloom' }),
					text('bl-tagline', 'Nothing blooms by accident.'), pill('Let’s Get Started', forward, 'is-placed'));
				page.toggleAttribute('data-ready', ready);
				break;
			case 'phone':
				page.append(phonePage());
				break;
			case 'name':
				page.append(prompted('What’s your name?', field({
					label: 'Your name', enter: 'next', value: answers.name,
					onInput: (input) => {
						answers.name = input.value;
						blob.pulse();
						syncBlob(step);
					},
					onEnter: forward,
				})));
				break;
			case 'photo':
				page.append(...photoPage());
				break;
			case 'contacts':
			case 'location':
			case 'photos':
				page.append(div('bl-access', ...access(PERMISSIONS[which].title, PERMISSIONS[which].body)), next(answered.has(which)));
				break;
			case 'calendar':
				page.append(...calendarPage());
				break;
			case 'celebrate':
				if (store.photo) {
					page.append(h('span', { className: 'bl-face-button' }, h('img', { className: 'bl-glow is-mint', src: '/images/bloom/app/profile-glow.webp', alt: '' }),
						h('img', { className: 'bl-face', src: store.photo, alt: 'Your photo' })));
				}
				page.append(text('bl-welcome', `Welcome, ${answers.name.trim() || 'friend'}!`), next(true, 'Let’s Go'));
				break;
			case 'friends':
				page.append(band, ...friendsPage());
				break;
		}
		return page;
	};

	/* ---- Moving between pages ---- */

	const canGoForward = () => {
		switch (step) {
			case 'welcome': return ready;
			case 'phone': return onCode ? answers.code.length === 6 : answers.phone.length === 14;
			case 'name': return answers.name.trim() !== '';
			case 'photo': return !!store.photo;
			case 'celebrate': return true;
			case 'friends': return added.size >= 2;
			default: return answered.has(step);
		}
	};
	const beside = (by: 1 | -1): Step | undefined => STEPS[STEPS.indexOf(step) + by];

	const showCode = async (code: boolean) => {
		phone.keyboard.hide();
		void play(current, { opacity: 0 }, { duration: 140 });
		await wait(140);
		onCode = code;
		refresh();
		void play(current, { opacity: [0, 1] }, { duration: 140 });
		await wait(160);
		current.querySelector('input')?.focus({ preventScroll: true });
	};
	function forward() {
		if (turning || !canGoForward()) return;
		if (step === 'phone' && !onCode) return void showCode(true);
		const to = beside(1);
		if (to) turn(to);
	}
	const back = () => {
		if (step === 'phone' && onCode) return void showCode(false);
		const to = beside(-1);
		if (to) turn(to);
	};
	function finish() {
		if (added.size < 2) return;
		store.name = answers.name.trim() || store.name;
		done();
	}

	/** Slides this page off and the next one on beside it, from wherever a drag left them. */
	function turn(to: Step, page = build(to), from = 0) {
		if (turning) return;
		turning = true;
		phone.keyboard.hide();
		const side = STEPS.indexOf(to) > STEPS.indexOf(step) ? 1 : -1;
		if (!page.isConnected) pages.append(page);
		const leavingWelcome = step === 'welcome' || to === 'welcome';
		syncBlob(to, true);
		if (!leavingWelcome) blob.place.drift.target = -side * 393 * 0.45;
		const timing = spring(0.42, 0.92);
		void play(current, { transform: [`translateX(${from}px)`, `translateX(${-side * 393}px)`] }, timing);
		void play(page, { transform: [`translateX(${from + side * 393}px)`, 'none'] }, timing);
		// The blob changes over as the page all but arrives, well before the spring has fully settled.
		void wait(reducedMotion() ? 0 : 400).then(() => {
			const old = current;
			step = to;
			current = page;
			turning = false;
			blob.place.drift.target = 0;
			syncBlob(step);
			arrive();
			void wait(timing.duration).then(() => old !== current && old.remove());
		});
	}

	/** What a page does once it has settled. */
	const arrive = () => {
		[...dots.children].forEach((dot, i) => dot.toggleAttribute('data-on', STEPS[i] === step));
		dots.toggleAttribute('data-shown', step !== 'welcome' || ready);
		const at = step;
		if (at === 'phone' || at === 'name') {
			setTimeout(() => step === at && !turning && current.querySelector('input')?.focus({ preventScroll: true }), 250);
		} else if (at in PERMISSIONS && !answered.has(at)) {
			setTimeout(() => {
				if (step !== at || turning || answered.has(at) || root.querySelector('.bl-prompt') || !root.isConnected) return;
				phone.ask(PERMISSIONS[at as Permission].prompt, () => {
					answered.add(at);
					refresh();
				});
			}, 650);
		}
	};

	phone.keyboard.onChange = (height) => {
		if (!root.isConnected) return;
		// Pages rise just enough to keep the field in clear of the keyboard.
		const lift = height && (step === 'phone' || step === 'name') ? Math.max(0, 660.14 - (852 - height)) : 0;
		blob.setLift(lift);
		blob.place.keyboard.target = lift ? 1 : 0;
		pages.style.transform = lift ? `translateY(${-lift}px)` : '';
	};

	// Dragging sideways turns the page, only where its button would.
	root.addEventListener('pointerdown', (down) => {
		if (turning || down.button !== 0 || (down.target as Element).closest('input')) return;
		const scale = scaleOf(root);
		let travel = 0;
		let speed = 0;
		let last = down;
		let to: Step | undefined;
		let page: HTMLElement | null = null;
		const move = (e: PointerEvent) => {
			const x = (e.clientX - down.clientX) / scale;
			const y = (e.clientY - down.clientY) / scale;
			if (!travel && (Math.abs(x) < 24 || Math.abs(x) < Math.abs(y))) return;
			speed = (e.clientX - last.clientX) / scale / Math.max(1, e.timeStamp - last.timeStamp);
			last = e;
			travel = x;
			phone.keyboard.hide();
			const swaps = step === 'phone' && (x < 0 ? !onCode : onCode);
			const target = swaps ? undefined : x < 0 ? (canGoForward() ? beside(1) : undefined) : beside(-1);
			if (target !== to) {
				page?.remove();
				page = null;
				to = target;
				if (to) pages.append((page = build(to)));
			}
			const shown = to ? x : x * 0.22;
			current.style.transform = `translateX(${shown}px)`;
			if (page) page.style.transform = `translateX(${shown + (x < 0 ? 393 : -393)}px)`;
			if (step !== 'welcome' && to !== 'welcome') blob.place.drift.jump(shown * 0.45);
		};
		const up = () => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
			if (!travel) return;
			swallowClick();
			if (to && page && (Math.abs(travel) > 70 || speed * Math.sign(travel) > 0.8)) return turn(to, page, travel);
			blob.place.drift.target = 0;
			const timing = spring(0.52, 0.86);
			void play(current, { transform: 'none' }, timing);
			if (page) {
				const gone = page;
				void play(gone, { transform: `translateX(${travel < 0 ? 393 : -393}px)` }, timing).then(() => gone.remove());
			}
			if (step === 'phone' && Math.abs(travel) > 70) {
				if (travel < 0 && !onCode && canGoForward()) void showCode(true);
				else if (travel > 0 && onCode) back();
			}
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
	});

	/* ---- The opening ---- */

	/** The seed sits beside "bloom"; the word pulls away and the seed grows into the logo. */
	const open = async () => {
		const mark = current.querySelector<HTMLElement>('.bl-mark')!;
		const word = current.querySelector<HTMLElement>('.bl-wordmark')!;
		const tagline = current.querySelector<HTMLElement>('.bl-tagline')!;
		const button = current.querySelector<HTMLElement>('.bl-pill')!;
		const welcome = current;
		if (!reducedMotion()) {
			void play(word, [{ transform: 'none', opacity: 1, filter: 'none' }, { transform: 'translateX(70px)', opacity: 0, filter: 'blur(3px)' }], { duration: 450, delay: 1000, easing: 'ease-in' });
			void play(mark, { transform: ['translate(-45.34px, 21.3px) scale(0.3315)', 'none'] }, { ...spring(0.8, 0.82), delay: 1350 });
			void play(paper, { opacity: [0, 1] }, { duration: 1400, delay: 1350, easing: 'ease-out' });
			for (const [el, delay] of [[tagline, 2200], [button, 2500]] as const) {
				void play(el, [{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: 1300, delay, easing: 'ease-out' });
			}
			await wait(2500);
		}
		ready = true;
		welcome.toggleAttribute('data-ready', true);
		dots.toggleAttribute('data-shown', true);
	};

	current = build('welcome');
	pages.append(current);
	arrive();

	void open();
	return root;
}
