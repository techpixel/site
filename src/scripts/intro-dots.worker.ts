import { type DotsMessage, IntroDots } from './intro-dots-core';

let dots: IntroDots | null = null;
onmessage = ({ data }: MessageEvent<DotsMessage | { type: 'canvas'; canvas: OffscreenCanvas }>) => {
	if (data.type === 'canvas') {
		dots = new IntroDots(
			data.canvas,
			() => new OffscreenCanvas(1, 1),
			(draw) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(draw) : Number(setTimeout(draw, 16))),
			(startRise) => postMessage(startRise),
		);
	} else {
		dots?.handle(data);
	}
};
