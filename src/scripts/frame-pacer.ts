/** Aim for this long a frame (ms); while unfocused, or on a machine that can't keep up, twice that. */
const FRAME_MS = 1000 / 60;
const SLOW_FRAME_MS = 1000 / 30;
/** A frame this many times longer than aimed for is late. */
const LATE = 1.45;
/** Frames are judged this many at a time: struggling when more than this share are late, or a smaller share twice in a row. */
const WINDOW_FRAMES = 90;
const STRUGGLING_SHARE = 0.2;
const UNEVEN_SHARE = 0.08;
/** Frames let pass after a change, which is itself slow. */
const SETTLE_FRAMES = 10;
/** Longer gaps are the tab stalling, not the drawing. */
const STALL_MS = 500;
/** Render resolutions to step down through, as a share of the full one. */
const SCALES = [1, 0.8, 0.6] as const;
/** Good windows in a row before trying one step better; doubles, up to the most, each time that turns out too much. */
const RETRY_WINDOWS = 20;
const RETRY_WINDOWS_MAX = 320;

/**
 * Decides which display refreshes to draw on, always an even number apart, and keeps that rate steady on slower
 * machines: when frames keep coming late it lowers the render resolution step by step, and if that isn't enough, settles
 * for a steady 30 fps. If the machine frees up it works its way back.
 */
export class FramePacer {
	/** The display's refresh interval (ms), from the shortest gaps between recent ticks. */
	private refreshMs = 1000 / 120;
	private readonly gaps: number[] = [];
	private lastTick: number | null = null;
	private lastDraw: number | null = null;
	private level = 0;
	private slow = false;
	private skip = SETTLE_FRAMES;
	private frames = 0;
	private late = 0;
	private uneven = false;
	/** How late frames ran before the resolution was lowered. */
	private lateAtFull = 1;
	private goodWindows = 0;
	private retryAfter = RETRY_WINDOWS;
	private retrying = false;

	constructor(private readonly setScale: (scale: number) => void) {}

	/** Call on every animation frame; true when this one should be drawn. `judge` is false while slow frames are expected. */
	tick(now: number, focused: boolean, judge: boolean): boolean {
		if (this.lastTick !== null) this.gaps.push(now - this.lastTick);
		this.lastTick = now;
		if (this.gaps.length >= 24) {
			this.gaps.sort((a, b) => a - b);
			this.refreshMs = Math.max(1, this.gaps[6]);
			this.gaps.length = 0;
		}
		const target = focused && !this.slow ? FRAME_MS : SLOW_FRAME_MS;
		if (this.lastDraw !== null) {
			const elapsed = now - this.lastDraw;
			// Wait only if the next refresh is still in time.
			if (elapsed + this.refreshMs <= target + this.refreshMs * 0.2) return false;
			if (focused && judge && elapsed < STALL_MS) this.count(elapsed > target * LATE);
		}
		this.lastDraw = now;
		return true;
	}

	/** The loop has stopped, so the next frame has no previous one to be measured from. */
	pause() {
		this.lastTick = null;
		this.lastDraw = null;
	}

	private count(late: boolean) {
		if (this.skip > 0) {
			this.skip--;
			return;
		}
		this.frames++;
		if (late) this.late++;
		if (this.frames < WINDOW_FRAMES) return;
		const share = this.late / this.frames;
		this.frames = 0;
		this.late = 0;
		const wasUneven = this.uneven;
		this.uneven = share > UNEVEN_SHARE;
		if (share > STRUGGLING_SHARE || (this.uneven && wasUneven)) this.stepDown(share);
		else if (!this.uneven) this.stepUp();
	}

	private stepDown(share: number) {
		this.goodWindows = 0;
		if (this.retrying) this.retryAfter = Math.min(RETRY_WINDOWS_MAX, this.retryAfter * 2);
		this.retrying = false;
		if (this.level < SCALES.length - 1) {
			if (this.level === 0) this.lateAtFull = share;
			this.setLevel(this.level + 1);
		} else if (!this.slow && share > STRUGGLING_SHARE) {
			this.slow = true;
			// Fewer pixels made little difference, so something else is slow: take them back.
			this.setLevel(share > this.lateAtFull * 0.7 ? 0 : this.level);
		}
	}

	private stepUp() {
		if (this.level === 0 && !this.slow) {
			this.retrying = false;
			return;
		}
		if (++this.goodWindows < this.retryAfter) return;
		this.goodWindows = 0;
		this.retrying = true;
		if (this.slow) {
			this.slow = false;
			this.skip = SETTLE_FRAMES;
		} else this.setLevel(this.level - 1);
	}

	private setLevel(level: number) {
		this.skip = SETTLE_FRAMES;
		if (level === this.level) return;
		this.level = level;
		this.setScale(SCALES[level]);
	}
}
