import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Color } from "@earendil-works/pi-tui";
import { chooseBox, visibleWidth } from "./width.ts";

// Two heat samples per cell, from cold soot to bone-white. A zero sample
// shows the active terminal tint, or the terminal default when tint is off.
const COALS: Color[] = [
	0x401916, 0x741d12, 0xa2250f, 0xd3380d, 0xf3510e, 0xff782e,
	0xff9623, 0xffb52c, 0xffd05a, 0xffe49c, 0xfff0bd,
].map(rgb => ({ kind: "rgb", r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255 }));
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const MAX_COLUMNS = 240;
const EASE_TICKS = 4;
const COOLING_MS = 480;
const COOLING_STEPS = 12;
const COLD: string[] = [];
const STRAIGHT = new Int8Array(2 * LEVELS.length);

/** One direction per uninterrupted stretch of work, independent of effort. */
export function createDoomWind(random: () => number) {
	let active = false;
	let direction = 1;
	let phase = 0;
	let lean = 0;
	return (tasks: number): Readonly<Int8Array> => {
		if (tasks > 0) {
			if (!active) {
				direction = random() < 0.5 ? -1 : 1;
				phase = lean = 0;
				active = true;
			}
			lean = Math.min(1, lean + 1 / EASE_TICKS);
			// At Doom's 10 Hz: 0.75 cycles/s for one task, 2 for six,
			// approaching 2.5 without a hard count cutoff. Keep phase continuous.
			const cyclesPerSecond = 2.5 - 3.5 / (tasks + 1);
			phase = (phase + 2 * Math.PI * cyclesPerSecond / 10) % (2 * Math.PI);
		} else {
			active = false;
			lean = Math.max(0, lean - 1 / EASE_TICKS);
			if (!lean) return STRAIGHT;
		}

		// A travelling ripple, not a swinging pendulum. Each segment leans
		// the same way, with a phase lag so the tip follows the base.
		const offsets = new Int8Array(STRAIGHT.length);
		let bend = 0;
		for (let y = 1; y < offsets.length; y++) {
			bend += 1.15 + 0.9 * Math.sin(phase - y * 0.45);
			// Even the single visible half-row above the base at low effort
			// must stay on the chosen side during a trough.
			offsets[y] = direction * Math.max(active ? 1 : 0, Math.round(lean * bend));
		}
		return offsets;
	};
}

// Heat propagation inspired by Filipe Deschamps. Simulate the upright flame
// independently of the wind so its base stays fixed and repaints need no RNG.
function advance(heat: Float32Array, width: number, height: number, tick: number): void {
	let seed = Math.imul(tick, 0x9e3779b1);
	const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
	const floor = (height - 1) * width;
	for (let row = 0; row < floor; row += width) {
		for (let x = 0; x < width; x++) {
			const source = x - Math.round((random() - 0.5) * 1.8);
			const below = source >= 0 && source < width ? heat[row + width + source] : 0;
			const decay = (0.12 + random() * 1.94) / height;
			heat[row + x] = Math.max(0, below - decay);
		}
	}
	// Slowly moving hot spots give neighboring columns a shared root.
	for (let x = 0; x < width; x++) {
		const fuel = 0.74 + 0.16 * Math.sin(x * 0.51 + tick * 0.23) + 0.12 * Math.sin(x * 0.87 - tick * 0.14) + 0.11 * random();
		heat[floor + x] = height === 1 ? fuel * 0.35 : fuel;
	}
}

function paint(theme: Pick<Theme, "style">, heat: Float32Array, width: number, left: number, offsets: Readonly<Int8Array>, loss: number, backdrop?: Color): string[] {
	const rows: string[] = [];
	// Cool the last heat field without adding fuel or changing the wind.
	// The tips recede first; only the hottest coals survive.
	const visible = Math.ceil(heat.length / width * (1 - loss));
	const cutoff = heat.length - visible * width;
	const color = (row: number, x: number): Color | undefined => {
		// Clip wind at the edges instead of pulling heat from another row.
		if (row < cutoff || x < 0 || x >= width) return undefined;
		const intensity = Math.round((Math.min(1, heat[row + x]) - loss) * COALS.length);
		return intensity > 0 ? COALS[Math.min(COALS.length, intensity) - 1] : undefined;
	};
	const first = heat.length - 2 * width * Math.ceil(visible / 2);
	for (let row = first; row < heat.length; row += width * 2) {
		const y = (heat.length - row) / width - 1;
		const upper = offsets[y] ?? 0;
		const lower = offsets[y - 1];
		let lit = false;
		let line = " ".repeat(left);
		for (let x = 0; x < width;) {
			const top = color(row, x - upper);
			const bottom = color(row + width, x - lower);
			if (top || bottom) lit = true;
			const start = x++;
			while (x < width && color(row, x - upper) === top && color(row + width, x - lower) === bottom) x++;
			const length = x - start;
			if (!top && !bottom) {
				const gap = " ".repeat(length);
				line += backdrop ? theme.style(gap, { bg: backdrop }) : gap;
			} else if (top === bottom) line += theme.style("█".repeat(length), { fg: top, bg: backdrop });
			else if (bottom) line += theme.style("▄".repeat(length), { fg: bottom, bg: top ?? backdrop });
			else line += theme.style("▀".repeat(length), { fg: top, bg: backdrop });
		}
		if (!loss || lit || rows.length) rows.push(line);
	}
	return rows;
}

/** Only spinner ticks add heat. After settlement, elapsed time dims the last field. */
export function createDoomFire(theme: Pick<Theme, "style">, maxWidth: number, minMargin: number, wind: ReturnType<typeof createDoomWind>, backdrop?: Color) {
	let tick = 0;
	let pixels = 0;
	let offsets: Readonly<Int8Array> = STRAIGHT;
	let previous: { width: number; height: number; left: number; tick: number; loss: number; heat: Float32Array; rows: string[] } | undefined;
	return {
		// Move one half-cell at ignition and on every spinner tick. A level
		// change reverses direction from the current height, even mid-ramp.
		step(level: string | undefined, tasks = 0) {
			const target = 2 * (LEVELS.indexOf(level ?? "") + 1);
			pixels += Math.sign(target - pixels);
			tick++;
			offsets = wind(tasks);
		},
		invalidate() { previous = undefined; },
		render(columns: number, terminalRows: number, coolingMs = 0): string[] {
			if (coolingMs >= COOLING_MS) return COLD;
			const loss = Math.floor(Math.max(0, coolingMs) * COOLING_STEPS / COOLING_MS) / COOLING_STEPS;
			// Leave room for chat and the editor: allow one row per three lines
			// beyond the first nine, up to all five rows at a 24-line viewport.
			const height = Math.min(pixels, 2 * Math.floor((terminalRows - 9) / 3));
			const { boxWidth } = chooseBox(columns, maxWidth, minMargin);
			if (!Number.isSafeInteger(columns) || !(height > 0) || boxWidth < 24) return [];
			const width = Math.min(boxWidth, MAX_COLUMNS);
			const left = Math.floor((columns - width) / 2);
			const last = previous?.width === width && previous.height === height && previous.left === left ? previous : undefined;
			if (last?.tick === tick && last.loss === loss) return last.rows;
			if (visibleWidth("▄") !== 1 || visibleWidth("▀") !== 1 || visibleWidth("█") !== 1) return [];
			// Heat can live for at most `height` ticks. Warm up a new viewport or
			// skip straight to recent history after a long gap (at most ten steps).
			const heat = last?.heat ?? new Float32Array(width * height);
			const steps = last ? Math.min(height, tick - last.tick) : height;
			for (let t = tick - steps + 1; t <= tick; t++) advance(heat, width, height, t);
			const lines = paint(theme, heat, width, left, offsets, loss, backdrop);
			previous = { width, height, left, tick, loss, heat, rows: lines };
			return lines;
		},
	};
}
