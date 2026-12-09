import { PJ2_LEFT_PX, PJ2_WIDTH_PX } from './pj2-midnight';
import type { RibbonProjectSpec } from './ribbon-project-overlay';

export const PJ3_LEFT_PX = PJ2_LEFT_PX + PJ2_WIDTH_PX;
export const PJ3_WIDTH_PX = 894;

const lava = '/images/bloom/lava-pastel.svg';
const logo = '/images/bloom/logo.png';

// Figma 49:6470 (ribbon window) and 49:6477 (expanded portal).
export const BLOOM_PROJECT: RibbonProjectSpec = {
	leftPx: PJ3_LEFT_PX,
	widthPx: PJ3_WIDTH_PX,
	headerColor: 0x222222,
	window: {
		color: '#fbf7ef',
		images: [
			{ src: lava, x: 439 - 54.65 - 908.693 / 2, y: 92 - 736 / 2, width: 908.693, height: 736 },
			{ src: logo, x: 439.2 - 262.4 / 2, y: 91.99 - 81.981 / 2, width: 262.4, height: 81.981 },
		],
	},
	backdrop: {
		color: '#fbf7ef',
		images: [{ src: lava, x: -202.28, y: -197.7, width: 1301.801, height: 1054.4 }],
	},
	foreground: {
		images: [{ src: logo, x: 195, y: 194, width: 560.13, height: 175 }],
	},
};
