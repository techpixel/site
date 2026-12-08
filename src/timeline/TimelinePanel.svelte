<script lang="ts">
	import { Copy, MessageCircle, PanelBottomClose, PictureInPicture2 } from '@lucide/svelte';
	import type { Timeline } from './timeline.svelte';
	import './theme.css';
	import { copyFeedback } from './copy-feedback';

	let { timeline, windowed = false, onpopout, ondock }: {
		timeline: Timeline; windowed?: boolean; onpopout?: () => void; ondock?: () => void;
	} = $props();
	let expanded = $state(false);
	let copyStatus = $state('');
	const active = $derived(timeline.phaseAt(timeline.position));
	const comments = $derived(timeline.notes.filter(n => n.text.trim()));

	function comment() {
		timeline.commenting = !timeline.commenting;
		if (timeline.commenting && windowed) window.focus();
	}

	async function copy() {
		try {
			await copyFeedback(timeline, comments, location.pathname);
			copyStatus = 'Copied. Paste into your AI chat.';
		} catch { copyStatus = 'Copy failed'; }
	}

	function shortcut(e: KeyboardEvent) {
		if (e.key.toLowerCase() !== 'c' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
		if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return;
		e.preventDefault();
		comment();
	}

	$effect(() => {
		window.addEventListener('keydown', shortcut);
		return () => window.removeEventListener('keydown', shortcut);
	});
</script>

<section class="tl-theme panel">
	<header>
		{#if windowed}<strong>Phases</strong>{:else}
			<button class="btn" aria-expanded={expanded} onclick={() => expanded = !expanded}>Phases {expanded ? '▾' : '▸'}</button>
		{/if}
		<span class="position">{active?.id ?? 'Ribbon'} · {timeline.position.toFixed(1)}%</span>
		<button class="btn" aria-pressed={timeline.commenting} onclick={comment}><MessageCircle size={15}/> Comment</button>
		{#if windowed}<button class="btn icon" title="Dock timeline" onclick={ondock}><PanelBottomClose size={16}/></button>
		{:else}<button class="btn icon" title="Pop out timeline" onclick={onpopout}><PictureInPicture2 size={16}/></button>{/if}
	</header>
	<p class="guide">Choose a phase or scroll to a detail. Press <kbd>C</kbd> or choose <strong>Comment</strong>, then click a point or drag around an area.</p>
	{#if expanded || windowed}
		<nav aria-label="Ribbon phases">
			{#each timeline.phases as phase (phase.id)}
				<button class="btn" aria-current={active === phase ? 'step' : undefined}
					title={phase.label} onclick={() => timeline.seek((phase.start + phase.end) / 2)}>
					<strong>{phase.id}</strong> {phase.label}
				</button>
			{/each}
		</nav>
		<input type="range" min="0" max="100" step="0.01" aria-label="Browse scroll position"
			value={timeline.position} oninput={e => timeline.seek(e.currentTarget.valueAsNumber)} />
		{#if comments.length}
			<p class="guide">Select a comment to return to its highlighted area.</p>
			<div class="comments">
				{#each comments as note (note.id)}
					<button class="note" onclick={() => { timeline.seek(note.time); timeline.editing = note.id; }}>
						{#if note.pin?.preview}<img src={note.pin.preview} alt="Captured comment area" />{/if}
						<span><b>{note.pin?.area ? note.pin.target : 'Pinned point'}</b> · <strong>{timeline.phaseAt(note.time)?.id ?? 'Ribbon'} · {note.time.toFixed(1)}%</strong><br />{note.text}</span>
					</button>
				{/each}
			</div>
			<button class="btn sm" onclick={copy}><Copy size={14}/> Copy for AI</button>
			<span role="status">{copyStatus}</span>
		{/if}
	{/if}
</section>

<style>
	.panel { padding: 10px; border: 1px solid var(--tl-border); border-radius: 12px; background: var(--tl-card); max-height: 65dvh; overflow: auto; }
	header, nav { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
	.position { flex: 1; white-space: nowrap; font-variant-numeric: tabular-nums; }
	nav { margin: 12px 0 6px; }
	nav .btn { flex: 1 0 auto; }
	.btn[aria-current], .btn[aria-pressed=true] { background: var(--tl-primary); color: var(--tl-primary-foreground); }
	input { width: 100%; margin: 10px 0; accent-color: #eee; }
	.comments { margin-bottom: 6px; }
	.note { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; padding: 6px; border: 0; background: transparent; color: inherit; cursor: pointer; overflow-wrap: anywhere; }
	.note img { width: 70px; height: 46px; object-fit: contain; background: #222; border: 1px solid #666; border-radius: 4px; }
	.guide { margin: 8px 0 0; font-size: 13px; line-height: 1.45; color: #ccc; }
	.note:hover { background: var(--tl-accent); }
</style>
