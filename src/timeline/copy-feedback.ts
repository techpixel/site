import type { Note, Timeline } from './timeline.svelte';

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;

export async function copyFeedback(timeline: Timeline, notes: Note[], page: string) {
	const intro = [
		'Please update this site using my review comments below. Each comment describes a change to the indicated area of the scroll-driven helix.',
		`Page: ${page}. The scene is implemented in src/scripts/conical-helix.ts. To reproduce a comment, open the page with ?timeline, expand Phases, and move the scroll slider to the listed percentage. Viewport coordinates are measured from the top-left corner of the page.`,
	].join('\n\n');
	const blocks = [intro];
	const rich = document.createElement('div');
	const introText = document.createElement('p');
	introText.textContent = intro;
	rich.append(introText);
	let hasImage = false;

	for (const [index, note] of notes.entries()) {
		const phase = timeline.phaseAt(note.time);
		const lines = [
			`Comment ${index + 1} — ${phase ? phase.id + ' (' + phase.label + ')' : 'Ribbon'} at ${note.time.toFixed(2)}% scroll`,
		];
		if (note.pin) {
			const { area, target, viewport, x, y } = note.pin;
			lines.push(`Target: ${target}. Recorded viewport: ${viewport}.`);
			lines.push(area
				? `Selected rectangle: left ${percent(area.x)}, top ${percent(area.y)}, width ${percent(area.width)}, height ${percent(area.height)}.`
				: `Pinned point: ${percent(x)} from the left, ${percent(y)} from the top.`);
		}
		lines.push('My feedback:', note.text);
		const block = lines.join('\n');
		blocks.push(block);
		const paragraph = document.createElement('p');
		// Preserve the reviewer's wording and line breaks in rich-text paste destinations.
		for (const [i, line] of block.split('\n').entries()) {
			if (i) paragraph.append(document.createElement('br'));
			paragraph.append(line);
		}
		rich.append(paragraph);
		if (note.pin?.preview?.startsWith('data:image/')) {
			const img = document.createElement('img');
			img.src = note.pin.preview;
			img.alt = `Selected area for comment ${index + 1}`;
			rich.append(img);
			hasImage = true;
		}
	}

	const text = blocks.join('\n\n');
	if (hasImage && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
		try {
			await navigator.clipboard.write([new ClipboardItem({
				'text/plain': new Blob([text], { type: 'text/plain' }),
				'text/html': new Blob([rich.outerHTML], { type: 'text/html' }),
			})]);
			return;
		} catch { /* Some browsers support plain-text clipboard writes only. */ }
	}
	await navigator.clipboard.writeText(text);
}
