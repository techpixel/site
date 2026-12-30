// Bloom's people, places and hangouts, from the app's demo build (DemoCast.swift, RecapsView.swift, TodayView.swift):
// Nora and Leo are made up, so no real friend's name or face is on the web.

export type Feeling = 'Connected' | 'Energized' | 'At Ease' | 'Distant' | 'Draining' | 'Something Else';
export const FEELINGS: readonly Feeling[] = ['Connected', 'Energized', 'At Ease', 'Distant', 'Draining', 'Something Else'];
export const isDraining = (feeling: Feeling) => feeling === 'Distant' || feeling === 'Draining';

export type Range = 'today' | 'tomorrow' | 'thisWeek';
export const RANGES: readonly { id: Range; title: string }[] = [
	{ id: 'today', title: 'Today' },
	{ id: 'tomorrow', title: 'Tomorrow' },
	{ id: 'thisWeek', title: 'This Week' },
];
export type Period = 'week' | 'month';

export const BLOB_COLORS = {
	lavender: '#b28be9', apricot: '#e9b28b', turquoise: '#8be9e1', rose: '#e98bc2', lime: '#c2e98b', sky: '#8bc2e9',
	coral: '#e98b93', mint: '#8be9b2', butter: '#e9e18b', periwinkle: '#8b93e9', leaf: '#93e98b', orchid: '#e18be9',
} as const;

export interface Contact {
	name: string;
	firstName: string;
	initials: string;
	color: string;
	/** The drifting colour behind Home and Recaps. The app picks it by a hash of the name. */
	blob: { src: string; width: number; height: number };
	onBloom: boolean;
}

const MINT = { src: '/images/bloom/app/blob-mint.webp', width: 167.574, height: 174.27 };
const ORCHID = { src: '/images/bloom/app/blob-orchid.webp', width: 158.45, height: 152.631 };

const contact = (name: string, color: keyof typeof BLOB_COLORS, onBloom = true, blob = MINT): Contact => ({
	name,
	firstName: name.split(' ')[0],
	initials: name.split(' ').map((part) => part[0]).join(''),
	color: BLOB_COLORS[color],
	blob,
	onBloom,
});

export const NORA = contact('Nora Patel', 'rose', true, MINT);
export const LEO = contact('Leo Ortiz', 'sky', true, ORCHID);
export const CIRCLE: readonly Contact[] = [NORA, LEO];

export interface Invitee {
	contact: Contact;
	/** Who you both know, or a line on its own. */
	mutual?: string;
	andOthers?: boolean;
	note?: string;
}
const IN_CONTACTS = 'In your contacts';
export const INVITEES: readonly Invitee[] = [
	{ contact: contact('Maya Lindqvist', 'apricot', false), mutual: 'Nora' },
	{ contact: contact('Jonah Reyes', 'turquoise', false), mutual: 'Leo' },
	{ contact: contact('Ava Okafor', 'lavender', false), note: IN_CONTACTS },
	{ contact: contact('Ravi Menon', 'lime', false), mutual: 'Nora', andOthers: true },
	{ contact: contact('Clara Duval', 'coral', false), note: IN_CONTACTS },
	{ contact: contact('Owen Park', 'mint', false), mutual: 'Leo' },
	{ contact: contact('Isla Moreno', 'butter', false), note: IN_CONTACTS },
	{ contact: contact('Theo Brandt', 'periwinkle', false), note: IN_CONTACTS },
];

/* ---- Photos ---- */

export interface Photo {
	id: string;
	thumb: string;
	full: string;
}
const asset = (name: string): Photo => ({
	id: name,
	thumb: `/images/bloom/app/${name}-thumb.webp`,
	full: `/images/bloom/app/${name}.webp`,
});
const numbered = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);
/** Photos of each place, from Wikimedia Commons (credited in the app repo's PHOTO-CREDITS.md). */
const SPOT_PHOTOS: readonly { match: string[]; assets: string[] }[] = [
	{ match: ['Memorial Union'], assets: numbered('memorial-union', 3) },
	{ match: ['Celery Bog'], assets: numbered('celery-bog', 3) },
	{ match: ['Library'], assets: numbered('library', 3) },
	{ match: ['Lafayette Brewing', 'Main Street'], assets: numbered('downtown-lafayette', 3) },
	{ match: ['Climbing'], assets: numbered('climbing-gym', 3) },
	{ match: ['Farmers Market'], assets: numbered('farmers-market', 3) },
	{ match: ['Wabash', 'Riverfront'], assets: numbered('wabash-river', 3) },
	{ match: ['Purdue Mall', 'Bell Tower'], assets: numbered('purdue-campus', 4) },
	{ match: ['Home'], assets: ['cafe-3', 'cafe-1'] },
];
/** Two to four photos of a place, starting at a different one per hangout. */
function photosAt(place: string, seed: number): Photo[] {
	const at = place.toLowerCase();
	const pool = SPOT_PHOTOS.find(({ match }) => match.some((m) => at.includes(m.toLowerCase())))?.assets ?? numbered('cafe', 3);
	const count = Math.min(pool.length, 2 + (seed % 3));
	return Array.from({ length: count }, (_, i) => asset(pool[(seed + i) % pool.length]));
}

/* ---- Hangouts ---- */

export interface Hangout {
	id: number;
	contact: Contact;
	/** "Coffee with Nora": what you did. */
	title: string;
	/** "Monday · 2 hours · Eleventh House" */
	detail: string;
	startTime: string;
	place: string;
	/** Coming back often enough makes Bloom offer to name the place. */
	visits: number;
	placeName: string | null;
	placeTags: string[];
	namingDismissed: boolean;
	photos: Photo[];
	feelings: Set<Feeling>;
	reflection: string;
	highlightIn: Period[];
}

let nextId = 1;
type HangoutInit = Pick<Hangout, 'contact' | 'title' | 'detail' | 'startTime' | 'place'> & Partial<Hangout>;
const hangout = (init: HangoutInit): Hangout => ({
	id: nextId++,
	visits: 0,
	placeName: null,
	placeTags: [],
	namingDismissed: false,
	photos: [],
	feelings: new Set(),
	reflection: '',
	highlightIn: [],
	...init,
});

const shortPlace = (place: string) => place.split(',')[0];
export const spotOf = (h: Hangout) => h.placeName ?? shortPlace(h.place);
export const activityOf = (h: Hangout) => h.title.split(' with ')[0];
/** "Eleventh House with Nora", by your name for the place once it has one. */
export const headingOf = (h: Hangout) =>
	spotOf(h).toLowerCase() === 'home' ? `At home with ${h.contact.firstName}` : `${spotOf(h)} with ${h.contact.firstName}`;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** "Mon · 2 hours · Coffee" */
export function subheadingOf(h: Hangout) {
	const parts = h.detail.split(' · ');
	if (WEEKDAYS.includes(parts[0])) parts[0] = parts[0].slice(0, 3);
	if (parts.length >= 3) parts[parts.length - 1] = activityOf(h);
	else parts.push(activityOf(h));
	return parts.join(' · ');
}

function sampleHangouts(): Hangout[] {
	const hangouts = [
		hangout({
			contact: NORA,
			title: 'Coffee with Nora',
			detail: 'Monday · 2 hours · Eleventh House',
			startTime: '9 AM',
			place: 'Eleventh House, Lafayette',
			visits: 3,
			photos: [asset('plant'), asset('drink'), asset('cafe')],
			highlightIn: ['month'],
		}),
		hangout({
			contact: LEO,
			title: 'Climbing with Leo',
			detail: 'Sunday · 1 hr 30 min · Climbing gym',
			startTime: '4 PM',
			place: 'Climbing gym, Lafayette',
			feelings: new Set<Feeling>(['Energized', 'Connected']),
			reflection: 'we finally got the purple route. leo talked me through the last move and i didn’t fall for once',
			highlightIn: ['week'],
		}),
		hangout({
			contact: NORA,
			title: 'Dinner with Nora',
			detail: 'Saturday · 1 hr 20 min · Home',
			startTime: '7 PM',
			place: 'Home',
			feelings: new Set<Feeling>(['At Ease']),
			highlightIn: ['week', 'month'],
		}),
	];
	const plans = [
		['Lunch', '12 PM', '1 hour', 'Purdue Memorial Union'],
		['Walk', '5 PM', '45 min', 'Celery Bog'],
		['Study session', '3 PM', '2 hours', 'Hicks Library'],
		['Coffee', '10 AM', '1 hr 10 min', 'Vienna Cafe'],
	];
	const days = ['Friday', 'Thursday', 'Wednesday', 'Tuesday'];
	const answered: Feeling[][] = [['Connected'], ['At Ease'], ['Energized'], ['At Ease', 'Connected']];
	let step = 0;
	for (const [friend, count] of [[NORA, 7], [LEO, 5]] as const) {
		for (let i = 0; i < count; i++, step++) {
			const [activity, startTime, length, spot] = plans[step % plans.length];
			hangouts.push(hangout({
				contact: friend,
				title: `${activity} with ${friend.firstName}`,
				detail: `${days[step % days.length]} · ${length} · ${spot}`,
				startTime,
				place: `${spot}, Lafayette`,
				photos: photosAt(spot, step),
				feelings: new Set(answered[step % answered.length]),
			}));
		}
	}
	return hangouts;
}

/** Bloom noticed you near a friend, and asks before logging anything. */
export interface Sighting {
	contact: Contact;
	place: string;
	when: string;
	startTime: string;
}

export interface SavedPlace {
	name: string;
	place: string;
	tags: string[];
}

/* ---- Home's ideas ---- */

interface Outing {
	phrase: string;
	tags: string[];
}
const OUTINGS = {
	coffee: { phrase: 'grab a coffee', tags: ['coffee', 'casual'] },
	fries: { phrase: 'split some fries', tags: ['dinner', 'fries', 'casual'] },
	walk: { phrase: 'take a walk', tags: [] },
	study: { phrase: 'study together', tags: [] },
	movie: { phrase: 'catch a movie', tags: [] },
	dinner: { phrase: 'get dinner', tags: [] },
	hangOut: { phrase: 'hang out', tags: [] },
	meetUp: { phrase: 'meet up', tags: [] },
} satisfies Record<string, Outing>;
const OUTING_BY_TAG = new Map<string, Outing>(Object.entries({
	casual: OUTINGS.hangOut, studying: OUTINGS.study, study: OUTINGS.study, dinner: OUTINGS.dinner, movie: OUTINGS.movie,
	coffee: OUTINGS.coffee, walk: OUTINGS.walk, outside: OUTINGS.walk, fries: OUTINGS.fries,
}));

export interface Nudge {
	contact: Contact;
	seen: string;
	free: Partial<Record<Range, string>>;
	idea: string;
	outing: Outing;
	place?: string;
}
export const NUDGES: readonly Nudge[] = [
	{
		contact: NORA,
		seen: 'You saw them at Vienna Cafe yesterday.',
		free: { today: 'You’re both free at 4:00 PM.', thisWeek: 'You’re both free Wednesday at 4:00 PM.' },
		idea: 'grab a coffee?',
		outing: OUTINGS.coffee,
		place: 'Vienna Cafe',
	},
	{
		contact: LEO,
		seen: 'You saw them at the climbing gym on Sunday.',
		free: {
			today: 'You’re both free at 7:30 PM.',
			tomorrow: 'You’re both free at 6:00 PM.',
			thisWeek: 'You’re both free Friday evening.',
		},
		idea: 'split a plate of fries?',
		outing: OUTINGS.fries,
	},
];

/* ---- Store ---- */

export const TAG_IDEAS = ['casual', 'studying', 'dinner', 'movie'];

/** Everything the app remembers, shared by its screens. It lasts as long as the page does. */
export class Store {
	name = 'You';
	photo: string | null = null;
	settings = { push: true, reminders: true, nearby: true, recaps: true, onBreak: false };
	googleCalendars = 0;
	appleCalendar = false;
	hangouts = sampleHangouts();
	sightings: Sighting[] = [
		{ contact: LEO, place: 'Circle K, West Lafayette', when: 'Today at 6:13 PM', startTime: '6 PM' },
	];
	/** Places you've named, newest first. */
	savedPlaces: SavedPlace[] = [];
	private listeners = new Set<() => void>();

	/** Calls back after every change, until the returned function is called. */
	subscribe(listener: () => void) {
		this.listeners.add(listener);
		return () => void this.listeners.delete(listener);
	}
	changed() {
		for (const listener of [...this.listeners]) listener();
	}

	with(contact: Contact) {
		return this.hangouts.filter((h) => h.contact === contact);
	}

	/** Yes, you met: it becomes the newest hangout, which Home then asks about. */
	confirm(sighting: Sighting) {
		this.sightings = this.sightings.filter((s) => s !== sighting);
		const spot = shortPlace(sighting.place);
		this.hangouts.unshift(hangout({
			contact: sighting.contact,
			title: `Time with ${sighting.contact.firstName}`,
			detail: `Today · ${spot}`,
			startTime: sighting.startTime,
			place: sighting.place,
			photos: photosAt(spot, sighting.contact.name.length),
		}));
		this.changed();
	}
	dismiss(sighting: Sighting) {
		this.sightings = this.sightings.filter((s) => s !== sighting);
		this.changed();
	}

	/** Naming a place renames it everywhere Bloom mentions it. */
	namePlace(place: string, name: string, tags: string[]) {
		const earlier = this.savedPlaces.find((p) => p.place === place || p.name === place);
		const saved = { name, place: earlier?.place ?? place, tags };
		this.savedPlaces = [saved, ...this.savedPlaces.filter((p) => p.place !== saved.place)];
		// The full place before the short one, or its town would be left behind.
		const old = [saved.place, shortPlace(saved.place), earlier?.name].filter((o): o is string => !!o && o !== name);
		const renamed = (text: string) => old.reduce((line, o) => line.replaceAll(o, name), text);
		for (const h of this.hangouts) {
			h.title = renamed(h.title);
			h.detail = renamed(h.detail);
			h.place = renamed(h.place);
			if (h.place === name) {
				h.placeName = name;
				h.placeTags = [...tags];
			}
		}
		for (const s of this.sightings) s.place = renamed(s.place);
		this.changed();
	}

	/** What each card suggests. A place you've named shows on one card only, the one it suits best. */
	nudgeTitles(nudges: readonly Nudge[]): Map<Nudge, { idea: string; place: string | null }> {
		const titles = new Map<Nudge, { idea: string; place: string | null }>(nudges.map((n) => {
			if (!n.place) return [n, { idea: n.idea, place: null }];
			const named = this.savedPlaces.find((p) => shortPlace(p.place) === n.place || p.place === n.place)?.name ?? n.place;
			return [n, { idea: n.idea.replace(/\?$/, ''), place: `at ${named}?` }];
		}));
		const taken = new Set<Nudge>();
		this.savedPlaces.forEach((place, index) => {
			const free = nudges.filter((n) => !taken.has(n));
			const card =
				free.find((n) => n.seen.includes(shortPlace(place.place)) ||
					this.with(n.contact).some((h) => h.place === place.place || h.place === place.name)) ??
				free.find((n) => place.tags.some((tag) => n.outing.tags.includes(tag.toLowerCase()))) ??
				(index === 0 ? free[0] : undefined);
			if (!card) return;
			taken.add(card);
			const outing = place.tags.map((tag) => OUTING_BY_TAG.get(tag.toLowerCase())).find((o) => o) ?? OUTINGS.meetUp;
			titles.set(card, { idea: outing.phrase, place: `at ${place.name}?` });
		});
		return titles;
	}
	/** "You saw them at Vienna Cafe", by your own name for the place. */
	seen(nudge: Nudge) {
		return this.savedPlaces.reduce((line, p) => line.replaceAll(shortPlace(p.place), p.name), nudge.seen);
	}
}

/* ---- History ---- */

export const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];
/** The demo's log is October's; other months are made up, the same way each time. */
export const LOGGED_MONTH = 'October';

const PAST_OUTINGS: readonly [string, string[]][] = [
	['Coffee', ['Vienna Cafe', 'Eleventh House']],
	['Brunch', ['Another Broken Egg']],
	['Lunch', ['Purdue Memorial Union']],
	['Walk', ['Celery Bog', 'Wabash Riverfront', 'Purdue Mall']],
	['Study session', ['Hicks Library', 'Purdue Memorial Union']],
	['Dinner', ['Lafayette Brewing', 'Main Street']],
	['Bouldering', ['Climbing gym']],
	['Farmers market', ['Lafayette Farmers Market']],
];
const START_TIMES = ['9 AM', '10 AM', '12 PM', '1 PM', '3 PM', '5 PM', '7 PM'];
const LENGTHS = ['45 min', '1 hour', '1 hr 30 min', '2 hours', '3 hours'];

/** The app's own generator (64-bit LCG), so each month shows the same entries as on the phone. */
function roller(seed: number) {
	let state = BigInt.asUintN(64, BigInt(seed) * 2654435761n + 1n);
	return (upper: number) => {
		state = BigInt.asUintN(64, state * 6364136223846793005n + 1442695040888963407n);
		return Number((state >> 33n) % BigInt(Math.max(1, upper)));
	};
}

export function inventedHangouts(friend: Contact, month: string): Hangout[] {
	const seed = MONTHS.indexOf(month) * 31 + friend.name.length;
	const next = roller(seed);
	const feelings = FEELINGS.filter((f) => f !== 'Something Else');
	return Array.from({ length: 3 + next(4) }, () => {
		const [activity, spots] = PAST_OUTINGS[next(PAST_OUTINGS.length)];
		const spot = spots[next(spots.length)];
		const picked = new Set<Feeling>();
		for (let n = 1 + next(2); n > 0; n--) picked.add(feelings[next(feelings.length)]);
		return hangout({
			contact: friend,
			title: `${activity} with ${friend.firstName}`,
			detail: `${WEEKDAYS[next(WEEKDAYS.length)]} · ${LENGTHS[next(LENGTHS.length)]} · ${spot}`,
			startTime: START_TIMES[next(START_TIMES.length)],
			place: `${spot}, Lafayette`,
			photos: photosAt(spot, seed + next(7)),
			feelings: picked,
		});
	});
}

/** "1–7", "8–14"… for each week of a month this year, up to today. */
function weekRanges(month: string): string[] {
	const now = new Date();
	const index = MONTHS.indexOf(month);
	const days = new Date(now.getFullYear(), index + 1, 0).getDate();
	const last = now.getMonth() === index ? now.getDate() : days;
	const ranges: string[] = [];
	for (let day = 1; day <= last; ) {
		const end = Math.min(days, day + 6 - new Date(now.getFullYear(), index, day).getDay());
		ranges.push(`${day}–${end}`);
		day = end + 1;
	}
	return ranges;
}

/** A month's entries spread over its last weeks, newest first. */
export function weeksOf(hangouts: Hangout[], month: string): { label: string; hangouts: Hangout[] }[] {
	if (!hangouts.length) return [];
	const labels = weekRanges(month);
	const used = labels.slice(-Math.min(3, labels.length, hangouts.length)).reverse();
	const perWeek = Math.ceil(hangouts.length / used.length);
	return Array.from({ length: Math.ceil(hangouts.length / perWeek) }, (_, i) => ({
		label: used[Math.min(i, used.length - 1)],
		hangouts: hangouts.slice(i * perWeek, (i + 1) * perWeek),
	}));
}

/** What the feelings add up to, said plainly. */
export function insightOn(hangouts: Hangout[]) {
	const logged = hangouts.flatMap((h) => [...h.feelings]);
	if (!logged.length) return 'not enough logged yet to see a pattern';
	return logged.filter(isDraining).length * 2 > logged.length
		? 'this person tends to leave you drained'
		: 'you usually feel positive and energized by this person';
}

/** "DECEMBER 27–2" for a week, "DECEMBER" for the month. */
export function periodLabel(period: Period, weeksBack: number) {
	const now = new Date();
	if (period === 'month') return MONTHS[now.getMonth()].toUpperCase();
	const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() - weeksBack * 7);
	const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
	return `${MONTHS[start.getMonth()].toUpperCase()} ${start.getDate()}–${end.getDate()}`;
}
