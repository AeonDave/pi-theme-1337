import { rgb, tickRandom, type StripSource } from "./effect-strip.ts";

// Synthetic readouts only. Nothing here is taken from a prompt, machine or tool.
const MODES = ["SCAN", "SYNC", "ECHO", "DATA"];
const MESSAGES = [
	"OPTICAL SWEEP", "MAP DEPTH", "BUFFER FRAME", "TRACE SIGNAL",
	"PATTERN MATCH", "SYNC FILTERS", "PHASE SHIFT", "READ MATRIX",
	"CHECK EDGES", "ECHO FOUND", "SCAN SECTOR", "RESOLVE IMAGE",
	"ALIGN GRID", "SEARCH MEMORY", "REFINE FOCUS", "PARITY CHECK",
	"SCAN RESUMED", "SIGNAL FAINT", "COMPARE FRAME", "NO MATCH",
];
const RED = [0x39040c, 0x660912, 0x921320, 0xb72330, 0xe23341, 0xff5360, 0xff817d, 0xffb4ab].map(rgb);

// Five rows of three bits per letter (five for N). These four short legends
// are drawn with half-blocks, independently of the terminal's text font.
const GLYPHS = new Map<string, number[]>([
	["A", [2, 5, 7, 5, 5]], ["C", [7, 4, 4, 4, 7]], ["D", [6, 5, 5, 5, 6]],
	["E", [7, 4, 6, 4, 7]], ["H", [5, 5, 7, 5, 5]], ["N", [17, 25, 21, 19, 17]],
	["O", [7, 5, 5, 5, 7]], ["S", [7, 4, 7, 1, 7]], ["T", [7, 2, 2, 2, 2]],
	["Y", [5, 5, 2, 2, 2]],
]);

function readout(id: number, columns: number, row: number): string {
	// Mix adjacent serials before drawing IDs so they don't form a counter.
	const mixed = Math.imul(id, 0x85ebca6b);
	const random = tickRandom(mixed ^ (mixed >>> 16));
	const hex = Math.floor(random() * 65536).toString(16).toUpperCase().padStart(4, "0");
	// Rotate through five disjoint groups so a five-line log never repeats itself.
	const group = ((id % 5) + 5) % 5;
	const message = MESSAGES[group + 5 * Math.floor(random() * (MESSAGES.length / 5))];
	const value = Math.floor(random() * 4096).toString(16).toUpperCase().padStart(3, "0");
	const body = columns < 23 ? MODES[id & 3] + " " + hex
		: hex + "  " + message.padEnd(13) + (columns >= 30 ? " / " + value : "");
	return ((row === 0 ? "> " : "  ") + body).padEnd(columns);
}

export function diagnosticHud(seed: number): StripSource {
	let phase = 0;
	return {
		step(tasks) { phase += 1 + tasks / (tasks + 3); },
		frame(width, height, _tick, loss) {
			// A new line every few ticks. Derive older records by sequence
			// number so they travel down intact, even across a resize or repaint.
			const serial = Math.floor((phase + 0.43 * Math.sin(phase * 0.81)) / 2.5);
			const mode = (seed + Math.floor(serial / 4)) & 3;
			const columns = width >= 46 ? 30 : width >= 35 ? 23 : 13;
			const labels = Array.from({ length: Math.ceil(height / 2) }, (_, row) => ({
				text: readout(seed + serial - row, columns, row),
				fg: RED[Math.max(0, Math.round((7 - row) * (1 - loss)))],
			}));
			const pixels = new Uint8Array(width * height);
			// Coordinates in the diagrams run top-left to bottom-right.
			const dot = (x: number, y: number, brightness: number) => {
				if (x >= columns && x < width && y >= 0 && y < height) {
					const i = (height - 1 - y) * width + x;
					pixels[i] = Math.max(pixels[i], brightness);
				}
			};

			let start = columns;
			if (width >= 70 && height >= 5) {
				let x = start;
				const top = Math.floor((height - 5) / 2);
				for (const letter of MODES[mode]) {
					const glyph = GLYPHS.get(letter)!;
					const size = letter === "N" ? 5 : 3;
					for (let y = 0; y < 5; y++) {
						for (let bit = 0; bit < size; bit++) {
							if (glyph[y] & (1 << bit)) dot(x + size - 1 - bit, top + y, 6);
						}
					}
					x += size + 1;
				}
				start += 20;
			}

			const room = width - start;
			const split = room >= 30 ? Math.floor(room * 0.51) : room;
			const center = (height - 1) / 2;
			// Live scope: a dim baseline and a moving, amplitude-modulated signal.
			for (let x = 0; x < split; x++) {
				const p = x * 0.47 + phase * 0.68;
				const wave = Math.sin(p) * (0.62 + 0.38 * Math.cos(p * 0.37 + mode));
				if (x % 3 === 0) dot(start + x, Math.round(center), 2);
				dot(start + x, Math.round(center * (1 + wave)), 5 + Math.round(2 * Math.cos(p)));
			}

			const panel = start + split + 3;
			const span = width - panel;
			if (mode % 2 === 0 && height >= 6 && span > 0) {
				// Animated split bus. A pulse fans out from one node to two.
				const fork = Math.floor(span / 3);
				const mid = Math.floor(center);
				const cursor = Math.floor(phase * 1.6) % span;
				const node = (x: number, y: number) => {
					for (let dx = -1; dx <= 1; dx++) {
						for (let dy = -1; dy <= 1; dy++) {
							if (dx || dy) dot(panel + x + dx, y + dy, Math.abs(x - cursor) <= 2 ? 8 : 5);
						}
					}
				};
				node(1, mid);
				node(span - 2, 1);
				node(span - 2, height - 2);
				for (let y = 1; y < height - 1; y++) dot(panel + fork, y, 3);
				for (let x = 3; x < span - 3; x++) {
					const light = Math.max(3, 8 - Math.abs(x - cursor) * 2);
					if (x <= fork) dot(panel + x, mid, light);
					if (x >= fork) {
						dot(panel + x, 1, light);
						dot(panel + x, height - 2, light);
					}
				}
			} else {
				// A bank of narrow spectrum bars, including a peak on each bar.
				for (let x = 0; x < span; x += 2) {
					const amplitude = 0.5 + 0.27 * Math.sin(x * 0.37 + phase) + 0.22 * Math.sin(x + phase * 0.41);
					// Allow a quiet bin to go dark even in a one-row spectrum.
					const peak = height - Math.round(height * amplitude);
					for (let y = peak; y < height; y++) dot(panel + x, y, y === peak ? 7 : 3);
				}
			}
			return {
				labels,
				pixel(x: number, y: number) {
					const light = pixels[y * width + x];
					return light ? RED[Math.round((light - 1) * (1 - loss))] : undefined;
				},
			};
		},
	};
}
