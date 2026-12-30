import meta from '../meta.json';

/** The projects with a page of their own: a case study at /work/<id>, or Bloom's app at /bloom. meta.json's text wins once filled in. */
export const CASE_STUDIES = {
	horizons: {
		title: meta.horizons.title || 'Hack Club’s Horizons · Manitej Boorgu',
		description: meta.horizons.description || 'Branding & UI/UX for a collection of hackathons across the world.',
	},
	midnight: {
		title: meta.midnight.title || 'Hack Club’s Midnight · Manitej Boorgu',
		description: meta.midnight.description || 'Branding & UI/UX for a hackathon in Vienna.',
	},
	bloom: {
		title: meta.bloom.title || 'Bloom · Manitej Boorgu',
		description: meta.bloom.description || 'Bloom notices the time you spend with friends in person, asks how it felt, and shows you the story of your friendships across the week and the month.',
	},
} as const;

export type CaseId = keyof typeof CASE_STUDIES;

export const isCaseId = (id: string): id is CaseId => Object.hasOwn(CASE_STUDIES, id);
export const casePath = (id: CaseId) => (id === 'bloom' ? '/bloom' : `/work/${id}`);
/** The case study at a URL's path, if there is one. */
export const caseAtPath = (path: string): CaseId | null => {
	const at = path.replace(/\/$/, '');
	return (Object.keys(CASE_STUDIES) as CaseId[]).find((id) => casePath(id) === at) ?? null;
};
