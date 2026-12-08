<script lang="ts">
	import TimelinePanel from './TimelinePanel.svelte';
	import CommentLayer from './CommentLayer.svelte';
	import { timeline } from './timeline.svelte';
	import { popOut } from './popout';
	let blocked = $state(false);
	$effect(() => timeline.loadComments());
</script>

<CommentLayer {timeline} />
<div class="tl-root">
	{#if blocked}<p>Allow popups to open the timeline in its own window.</p>{/if}
	{#if !timeline.poppedOut}
		<TimelinePanel {timeline} onpopout={() => blocked = !popOut(timeline)} />
	{/if}
</div>

<style>
	.tl-root { position: fixed; left: 16px; bottom: 16px; width: min(780px, calc(100vw - 32px)); z-index: 9999; }
	p { background: #171717; color: white; padding: 8px; }
</style>
