<script lang="ts">
	import { ArrowUp, MessageCircle, Trash } from '@lucide/svelte';
	import type { Note, Pin, Timeline } from './timeline.svelte';
	import './theme.css';

	let { timeline }: { timeline: Timeline } = $props();
	const time = $derived(timeline.position);
	const pinned = $derived(timeline.notes.filter((n): n is Note & { pin: Pin } =>
		!!n.pin && Math.abs(time - n.time) <= 0.25));
	const editing = $derived(pinned.find(n => n.id === timeline.editing));

	let drag = $state<{ id: number; x: number; y: number; endX: number; endY: number } | null>(null);
	function bounds(x: number, y: number, endX: number, endY: number) {
		const w = window.innerWidth, h = window.innerHeight;
		const width = Math.min(w, Math.max(12, Math.abs(endX - x)));
		const height = Math.min(h, Math.max(12, Math.abs(endY - y)));
		return {
			x: Math.max(0, Math.min(w - width, Math.min(x, endX))) / w,
			y: Math.max(0, Math.min(h - height, Math.min(y, endY))) / h,
			width: width / w, height: height / h,
		};
	}
	function saveArea(area: ReturnType<typeof bounds>) {
		const capture = timeline.captureArea?.(area);
		timeline.addNote(time, {
			x: area.x + area.width / 2, y: area.y + area.height / 2,
			area, target: 'Selected area', ...capture, viewport: `${innerWidth}×${innerHeight}`,
		});
		timeline.commenting = false;
		drag = null;
	}
	function finish(e: PointerEvent) {
		if (!drag || drag.id !== e.pointerId) return;
		saveArea(Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5
			? bounds(e.clientX - 48, e.clientY - 32, e.clientX + 48, e.clientY + 32)
			: bounds(drag.x, drag.y, e.clientX, e.clientY));
	}
	// Esc leaves comment mode
	$effect(() => {
		if (!timeline.commenting) return;
		const onkey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') { timeline.commenting = false; drag = null; }
		};
		window.addEventListener('keydown', onkey);
		return () => window.removeEventListener('keydown', onkey);
	});

	// Clicking anywhere else closes the open comment
	$effect(() => {
		if (!editing) return;
		const id = editing.id;
		const onpointer = (e: PointerEvent) => {
			const el = e.target as Element | null;
			if (el?.closest?.(`[data-comment="${id}"]`)) return;
			close(id);
		};
		window.addEventListener('pointerdown', onpointer, true);
		return () => window.removeEventListener('pointerdown', onpointer, true);
	});

	function open(note: Note) {
		if (time !== null) timeline.seek(note.time);
		timeline.editing = note.id;
	}

	function close(id: string) {
		if (timeline.editing === id) timeline.editing = null;
		timeline.tidyNote(id);
	}

	function focus(el: HTMLTextAreaElement) {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				el.focus();
				el.setSelectionRange(el.value.length, el.value.length);
			});
		});
		return () => cancelAnimationFrame(frame);
	}
</script>

<div class="tl-comments" class:composing={!!editing}>
	{#if timeline.commenting}
		<button class="catcher" aria-label="Select a comment area"
			onpointerdown={e => {
				if (e.button !== 0 || !e.isPrimary) return;
				e.currentTarget.setPointerCapture(e.pointerId);
				drag = { id: e.pointerId, x: e.clientX, y: e.clientY, endX: e.clientX, endY: e.clientY };
			}}
			onpointermove={e => { if (drag?.id === e.pointerId) { drag.endX = e.clientX; drag.endY = e.clientY; } }}
			onpointerup={finish} onpointercancel={() => drag = null}
			onclick={e => { if (e.detail === 0) saveArea(bounds(innerWidth/2-48, innerHeight/2-32, innerWidth/2+48, innerHeight/2+32)); }}
		></button>
		<div class="tl-theme hint">Drag around an area or click a detail. Press Esc to cancel.</div>
		{#if drag}
			{@const area = bounds(drag.x, drag.y, drag.endX, drag.endY)}
			<div class="outline" style:left="{area.x * 100}%" style:top="{area.y * 100}%"
				style:width="{area.width * 100}%" style:height="{area.height * 100}%"></div>
		{/if}
	{/if}

	{#each pinned as note (note.id)}
		{@const isOpen = editing?.id === note.id}
		{@const area = note.pin.area}
		{#if area && !timeline.commenting}
			<div class="outline" class:selected={isOpen}
				style:left="{area.x * 100}%" style:top="{area.y * 100}%"
				style:width="{area.width * 100}%" style:height="{area.height * 100}%"></div>
		{/if}
		<div class="pin" class:open={isOpen} class:placing={timeline.commenting}
			style:left="{(area?.x ?? note.pin.x) * 100}%"
			style:top="{(area?.y ?? note.pin.y) * 100}%"
			data-comment={note.id}
		>
			{#if isOpen}
				<div class="bubble composer" class:right={note.pin.x < 0.5} class:bottom={note.pin.y < 0.5}>
					<strong>{area ? note.pin.target : 'Pinned point'}</strong>
					{#if note.pin.preview}<img src={note.pin.preview} alt="Captured comment area" />{/if}
					<textarea
						{@attach focus}
						value={note.text}
						rows="1"
						placeholder="Add a comment"
						oninput={(e) => timeline.updateNote(note.id, { text: e.currentTarget.value })}
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
								e.preventDefault();
								close(note.id);
							}
						}}
					></textarea>
					<small>Enter to save · Shift + Enter for a new line</small>
					<div class="row">
						<span class="meta">{timeline.phaseAt(note.time)?.id ?? 'Ribbon'} · {note.time.toFixed(2)}%</span>
						<button class="icon" title="Delete" onclick={() => timeline.removeNote(note.id)}>
							<Trash size={16} />
						</button>
						<button class="icon send" title="Save (Enter)" onclick={() => close(note.id)} disabled={!note.text.trim()}>
							<ArrowUp size={16} strokeWidth={2.5} />
						</button>
					</div>
				</div>
			{:else}
				<button class="bubble" onclick={() => open(note)} aria-label="Comment at {timeline.phaseAt(note.time)?.id ?? 'Ribbon'} · {note.time.toFixed(2)}%">
					<MessageCircle size={16} /><span class="preview">
						<span class="text">{note.text}</span>
						<span class="meta">{timeline.phaseAt(note.time)?.id ?? 'Ribbon'} · {note.time.toFixed(2)}%</span>
					</span>
				</button>
			{/if}
		</div>
	{/each}
</div>

<style>
	.tl-comments {
		position: fixed;
		inset: 0;
		z-index: 9998;
		pointer-events: none;
		font-family: Inter, system-ui, -apple-system, sans-serif;
		-webkit-font-smoothing: antialiased;
	}

	.catcher { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: transparent; cursor: crosshair; pointer-events: auto; touch-action: none; }
	.outline { position: absolute; box-sizing: border-box; border: 2px solid #ffbd37; box-shadow: 0 0 0 1px #211a10, inset 0 0 0 1px #211a10; pointer-events: none; }
	.outline.selected { background: rgb(255 189 55 / 8%); }
	.tl-comments.composing { z-index: 10000; }
	/* shadcn-style toast */
	.hint {
		position: absolute;
		top: 16px;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 10px 16px;
		border-radius: 12px;
		border: 1px solid var(--tl-border);
		background: var(--tl-popover);
		font-weight: 500;
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 40%),
			0 4px 6px -4px rgb(0 0 0 / 40%);
	}

	.pin { position: absolute; pointer-events: auto; }
	.pin.placing { display: none; }
	.pin.open { z-index: 1; }
	.bubble { box-sizing: border-box; background: #fff; color: #151515; border: 1px solid #222; box-shadow: 0 4px 16px #0004; }
	button.bubble { border-radius: 50%; width: 28px; height: 28px; padding: 5px; cursor: pointer; transform: translate(-50%, -50%); }
	.composer { position: fixed; left: 12px; top: 12px; border-radius: 10px; width: min(280px, calc(100vw - 24px)); }
	.composer.right { left: auto; right: 12px; }
	.composer.bottom { top: auto; bottom: 12px; }
	.composer strong { display: block; margin-bottom: 6px; font-size: 13px; }
	.composer img { display: block; max-width: 100%; max-height: 92px; margin: 6px 0; border: 1px solid #888; }
	.preview {
		display: none;
	}

	/* Hovering a pin shows its comment, like the "Comment Example" pill */
	button.bubble:hover .preview {
		position: absolute; background: white; border-radius: 8px; width: max-content;
		display: flex;
		flex-direction: column;
		gap: 4px;
		max-width: min(320px, 80vw);
		padding: 12px 18px;
	}

	.text {
		font-size: 16px;
		line-height: 1.35;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.meta {
		font-size: 12px;
		color: rgba(0, 0, 0, 0.5);
		font-variant-numeric: tabular-nums;
	}

	.composer {
		padding: 12px 12px 10px 18px;
		cursor: default;
	}

	textarea {
		all: unset;
		box-sizing: border-box;
		display: block;
		width: 100%;
		field-sizing: content;
		min-height: 22px;
		max-height: 200px;
		font-size: 16px;
		line-height: 1.35;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		color: #000;
	}

	textarea::placeholder {
		color: rgba(0, 0, 0, 0.4);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-top: 8px;
	}

	.row .meta {
		flex: 1;
	}

	.icon {
		all: unset;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 999px;
		color: rgba(0, 0, 0, 0.6);
		cursor: pointer;
	}

	.icon:hover {
		background: rgba(0, 0, 0, 0.08);
		color: #000;
	}

	.send {
		background: #000;
		color: #fff;
	}

	.send:hover {
		background: #333;
		color: #fff;
	}

	.send:disabled {
		opacity: 0.3;
		cursor: default;
	}
</style>
