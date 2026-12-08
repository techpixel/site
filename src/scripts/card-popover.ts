export interface CardPopoverSpec {
	title: string;
	description: string;
	imageSrc: string;
	imageAlt: string;
}

export interface CardPopoverHover {
	id: string;
	anchorX: number;
	anchorY: number;
	popover: CardPopoverSpec;
}

export const HORIZONS_POPOVER: CardPopoverSpec = {
	title: 'Hack Club Horizons',
	description:
		'Horizons was a series of 6 hackathons around the world in San Francisco, Sydney, Berlin, Singapore, Toronto, and Cairo! We had 50 organizers and 350 attendees across all events. 650 teens worked for over 23,000 hours on over 1,700 approved technical projects as a part of Horizons.',
	imageSrc: '/images/horizons-temp.jpg',
	imageAlt: 'Hack Club Horizons',
};
