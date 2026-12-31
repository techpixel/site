/** The section nav's menu on small screens: the button in the corner opens it, and picking something or tapping elsewhere closes it. */
export function initNavMenu() {
	const nav = document.getElementById('section-nav');
	const button = document.getElementById('section-nav-menu');
	if (!nav || !button) return;

	const setOpen = (open: boolean) => {
		nav.toggleAttribute('data-menu-open', open);
		button.setAttribute('aria-expanded', String(open));
	};
	button.addEventListener('click', () => setOpen(!nav.hasAttribute('data-menu-open')));
	nav.addEventListener('click', (e) => {
		if ((e.target as Element).closest('[data-nav-id], [data-nav-divider], a')) setOpen(false);
	});
	window.addEventListener('pointerdown', (e) => {
		if (!nav.contains(e.target as Node)) setOpen(false);
	}, true);
	window.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape' || !nav.hasAttribute('data-menu-open')) return;
		setOpen(false);
		button.focus();
	});
}
