export interface CardPopoverSpec {
	title: string;
	description?: string;
	badgeSrc?: string;
	imageSrc: string;
	imageAlt: string;
}

export interface CardPopoverContent {
	id: string;
	popover: CardPopoverSpec;
}

export interface CardPopoverHover extends CardPopoverContent {
	anchorX: number;
	anchorY: number;
}

export const HORIZONS_POPOVER: CardPopoverSpec = {
	title: 'Hack Club Horizons',
	description:
		'Horizons was a series of 6 hackathons around the world in San Francisco, Sydney, Berlin, Singapore, Toronto, and Cairo! We had 50 organizers and 350 attendees across all events. 650 teens worked for over 23,000 hours on over 1,700 approved technical projects as a part of Horizons.',
	badgeSrc: '/images/horizons-badge.svg',
	imageSrc: '/images/horizons-temp.jpg',
	imageAlt: 'Hack Club Horizons',
};

export const MIDNIGHT_POPOVER: CardPopoverSpec = {
	title: 'Hack Club Midnight',
	description:
		'A murder mystery hackathon in Vienna hosted by Hack Club.',
	badgeSrc: '/images/midnight/badge.svg',
	imageSrc: '/images/midnight/preview.webp',
	imageAlt: 'Hack Club Midnight website, logo, and printed program',
};

export const BLOOM_POPOVER: CardPopoverSpec = {
	title: 'Bloom',
	description: 'Bloom project.',
	imageSrc: '/images/bloom/preview.webp',
	imageAlt: 'Bloom logo on a textured pastel background',
};

export const FIXED_PROJECT_POPOVERS = {
	horizons: HORIZONS_POPOVER,
	midnight: MIDNIGHT_POPOVER,
	bloom: BLOOM_POPOVER,
	warp: {
		title: 'WARP',
		imageSrc: '/images/warp/preview.webp',
		imageAlt: 'WARP wordmark and three colored variations of its grid artwork',
	},
} satisfies Record<string, CardPopoverSpec>;

export type FixedProjectId = keyof typeof FIXED_PROJECT_POPOVERS;
export const PROJECT_FACE_ANGLE = 360 / Object.keys(FIXED_PROJECT_POPOVERS).length;
