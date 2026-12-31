import type { TooltipContent } from './tooltip';

// Figma 52:8127 / 52:8141: what the Work cards' tooltip says
export const HACKCLUB_TOOLTIP: TooltipContent = {
	name: 'Hack Club',
	blurb:
		'Hack Club is an international non-profit dedicated to supporting teenage builders (“hackers”) in their journey. During my time at Hack Club, I designed and built educational high-agency programs from scratch.\n\nPrograms I’ve built have a combined spend of $1M, funding 12,000+ teenagers who have spent ~100,000 hours on 6,000+ projects. My work has been highly varied, ranging from UX design and full stack engineering, to product design and management.',
	link: 'hackclub.com ↗',
};

export const PURDUE_HACKERS_TOOLTIP: TooltipContent = {
	name: 'Purdue Hackers',
	blurb:
		'Purdue Hackers is a collective of hobbyists, engineers, and artists who believe that the best way of getting good at anything is by building technical and creative projects.\n\nI’m a volunteer organizer and designer for the Purdue Hackers team.',
	link: 'purduehackers.com ↗',
};

export const PROJECT_IDS = ['horizons', 'midnight', 'bloom', 'warp'] as const;

export type ProjectId = (typeof PROJECT_IDS)[number];

/** Where a click on a project without a case study goes. Each needs a `.case-view` in index.astro to go through. */
export const PROJECT_LINKS: { readonly [id in ProjectId]?: string } = {
	warp: 'https://www.figma.com/community/plugin/1700406956465918689/warp',
};
