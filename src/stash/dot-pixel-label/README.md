# Dot-pixel label (temporary stash)

This is the LED text animation from the post-spiral footer scene ("this is manitej dot com"). The footer scene itself
was removed from the site on 2026-12-15. Nothing imports this folder; it is parked here until it gets a new home.

- `label.ts`: `PostSpiralLabel`, formerly `src/scripts/post-spiral-label.ts`. It draws Luminator 8X16 text as round
  LEDs on the section headers' grid, on a screen-space quad in the three.js scene. Each character can be posed
  separately, and `charAt` hit-tests a letter.
- `animation.ts`: the animation that ran on the label, taken out of `conical-helix.ts` into `DotPixelLabelAnimator`.
  It does the left-to-right character glide-in, the hover lift with springs, and the fade-out, all snapped to whole LEDs.
- `footer-scene.patch`: the full removal, saved as a patch. It covers the outro scroll stage, camera draw-back, label
  wiring, note and Email Me link, coil spin, the nav's footer block, and the Allo 400 `@font-face`.

## Using it again

```ts
import { PostSpiralLabel } from '../stash/dot-pixel-label/label';
import { CHAR_LIFT, CHAR_SWIPE, DotPixelLabelAnimator } from '../stash/dot-pixel-label/animation';
import { LED_GRID } from './dot-matrix';
import { SECTION_HEADER_DOT_RADIUS } from './work-header';

const led = 40 / (16 * LED_GRID.pitchY); // 40px line height
const label = new PostSpiralLabel(
	{ text, pitchX: LED_GRID.pitchX * led, pitchY: LED_GRID.pitchY * led, dotRadius: SECTION_HEADER_DOT_RADIUS,
	  reachCols: CHAR_SWIPE, reachRows: CHAR_LIFT },
	requestFrame,
);
scene.add(label.mesh);
label.place(x, y, scale, viewWidth, viewHeight, renderer.getPixelRatio());
const anim = new DotPixelLabelAnimator(label, Array.from(text).length);
anim.setShown(true);
// per frame: if (anim.step(dt)) render;  on pointermove: anim.hover(canvasX, canvasY)
```

To bring the whole footer back, move `label.ts` back to `src/scripts/post-spiral-label.ts` and run
`git apply src/stash/dot-pixel-label/footer-scene.patch`.
