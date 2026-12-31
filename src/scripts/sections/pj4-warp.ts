import { PJ3_LEFT_PX, PJ3_WIDTH_PX } from './pj3-bloom';
import type { RibbonProjectSpec } from './ribbon-project-overlay';

export const PJ4_LEFT_PX = PJ3_LEFT_PX + PJ3_WIDTH_PX;
export const PJ4_WIDTH_PX = 894;
export const PROJECTS_END_PX = PJ4_LEFT_PX + PJ4_WIDTH_PX;

// Figma 41:4368 (ribbon window) and 51:7916 (expanded portal).
export const WARP_PROJECT: RibbonProjectSpec = {
	leftPx: PJ4_LEFT_PX,
	widthPx: PJ4_WIDTH_PX,
	headerColor: 0xffffff,
	window: {
		color: '#1e1c2f',
		images: [{ src: '/images/warp/front.svg', x: 0, y: 0, width: 878, height: 184 }],
	},
	backdrop: {
		color: '#1e1c2f',
		// Keep the outer cage handles inside the texture as the portal spreads.
		bleedX: 280,
		images: [{ src: '/images/warp/expanded-backdrop.svg', x: -280, y: -120, width: 1510, height: 802 }],
	},
	foreground: {
		images: [{ src: '/images/warp/wordmark-expanded.svg', x: 132, y: 207, width: 685, height: 148 }],
	},
};
