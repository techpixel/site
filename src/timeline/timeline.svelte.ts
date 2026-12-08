export interface Phase {
	id: string;
	label: string;
	start: number;
	end: number;
}

export interface Area {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Pin {
	area?: Area;
	preview?: string;
	x: number;
	y: number;
	target: string;
	viewport: string;
}

export interface Note {
	id: string;
	text: string;
	time: number;
	pin?: Pin;
}

const storageKey = 'timeline:Scroll timeline';

export class Timeline {
	readonly name = 'Scroll timeline';
	phases: Phase[] = $state.raw([]);
	position = $state(0);
	notes: Note[] = $state([]);
	editing = $state<string | null>(null);
	commenting = $state(false);
	poppedOut = $state(false);
	captureArea?: (area: Area) => { target: string; preview?: string };
	onSeek?: (position: number) => void;

	phaseAt(position: number) {
		return this.phases.find(p => position >= p.start && position < p.end);
	}

	seek(position: number) {
		this.onSeek?.(Math.min(100, Math.max(0, position)));
	}

	addNote(time: number, pin: Pin) {
		const note = { id: crypto.randomUUID(), text: '', time, pin };
		this.notes.push(note);
		this.notes.sort((a, b) => a.time - b.time);
		this.editing = note.id;
	}

	updateNote(id: string, patch: Pick<Note, 'text'>) {
		const note = this.notes.find(n => n.id === id);
		if (note) note.text = patch.text;
	}

	removeNote(id: string) {
		this.notes = this.notes.filter(n => n.id !== id);
		if (this.editing === id) this.editing = null;
	}

	tidyNote(id: string) {
		if (this.notes.some(n => n.id === id && !n.text.trim())) this.removeNote(id);
	}

	loadComments() {
		try {
			const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
			if (Array.isArray(saved?.notes)) {
				this.notes = saved.notes.filter((n: Note) =>
					n && typeof n.id === 'string' && typeof n.text === 'string' && Number.isFinite(n.time));
			}
		} catch { /* Storage is optional. */ }

		return $effect.root(() => {
			$effect(() => {
				const data = JSON.stringify({ notes: this.notes });
				try { localStorage.setItem(storageKey, data); } catch { /* Storage is optional. */ }
			});
		});
	}
}

export const timeline = new Timeline();
