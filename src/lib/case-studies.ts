/** The projects with a case study at /work/<id>. */
export const CASE_STUDIES = {
	horizons: {
		title: 'Hack Club’s Horizons · Manitej Boorgu',
		description: 'Branding & UI/UX for a collection of hackathons across the world.',
	},
	midnight: {
		title: 'Hack Club’s Midnight · Manitej Boorgu',
		description: 'Branding & UI/UX for a hackathon in Vienna.',
	},
} as const;

export type CaseId = keyof typeof CASE_STUDIES;

export const isCaseId = (id: string): id is CaseId => Object.hasOwn(CASE_STUDIES, id);
export const casePath = (id: CaseId) => `/work/${id}`;
/** The case study at a URL's path, if there is one. */
export const caseAtPath = (path: string): CaseId | null => {
	const id = /^\/work\/([^/]+)\/?$/.exec(path)?.[1] ?? '';
	return isCaseId(id) ? id : null;
};
