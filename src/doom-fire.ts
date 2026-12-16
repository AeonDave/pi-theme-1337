import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Color } from "@earendil-works/pi-tui";
import { chooseBox, visibleWidth } from "./width.ts";

// Two heat samples per terminal cell, from cold soot to bone-white. Zero is
// transparent: the tips need no assumption about OSC 11 or the user's backdrop.
const COALS: Color[] = [
	0x401916, 0x741d12, 0xa2250f, 0xd3380d, 0xf3510e, 0xff782e,
	0xff9623, 0xffb52c, 0xffd05a, 0xffe49c, 0xfff0bd,
].map(rgb => ({ kind: "rgb", r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255 }));
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const MAX_COLUMNS = 240;
const MAX_WIND_TASKS = 6;
const GUST_TICKS = 48;

// A wind-blown version of the fire propagation demonstrated by Filipe Deschamps.
// Walk downwards: each sample reads the previous tick's still-unmodified row
// below it. Never let a wind shift pull heat from the end of another row.
function advance(heat: Float32Array, width: number, height: number, tick: number, wind: number): void {
	let seed = Math.imul(tick, 0x9e3779b1);
	const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
	const floor = (height - 1) * width;
	for (let row = 0; row < floor; row += width) {
		for (let x = 0; x < width; x++) {
			// Shift the rising heat, not the widget or its bed of coals. Air
			// entering from outside the strip is cold, never the opposite edge.
			const source = x - Math.round(wind + (random() - 0.5) * 1.8);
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

function paint(theme: Pick<Theme, "style">, heat: Float32Array, width: number, left: number): string[] {
	const rows: string[] = [];
	const color = (index: number): Color | undefined => {
		if (index < 0) return undefined; // odd heights leave the top half transparent
		const intensity = Math.round(heat[index] * COALS.length);
		return intensity > 0 ? COALS[Math.min(COALS.length, intensity) - 1] : undefined;
	};
	const first = heat.length % (width * 2) ? -width : 0;
	for (let row = first; row < heat.length; row += width * 2) {
		let line = " ".repeat(left);
		for (let x = 0; x < width;) {
			const top = color(row + x);
			const bottom = color(row + width + x);
			const start = x++;
			while (x < width && color(row + x) === top && color(row + width + x) === bottom) x++;
			const length = x - start;
			if (!top && !bottom) line += " ".repeat(length);
			else if (top === bottom) line += theme.style("█".repeat(length), { fg: top });
			else if (bottom) line += theme.style("▄".repeat(length), { fg: bottom, bg: top });
			else line += theme.style("▀".repeat(length), { fg: top });
		}
		rows.push(line);
	}
	return rows;
}

/** A bounded simulation driven only by the supplied spinner tick, never by repaints. */
export function createDoomFire(theme: Pick<Theme, "style">, maxWidth: number, minMargin: number) {
	let tick = 0;
	let pixels = 0;
	let strength = 0;
	// One wind sample per possible pixel of vertical history. Repainting or
	// resizing mid-gust must not apply today's wind to yesterday's flames.
	const winds = new Float32Array(2 * LEVELS.length);
	let previous: { width: number; height: number; left: number; tick: number; heat: Float32Array; rows: string[] } | undefined;
	return {
		// Move one half-cell at ignition and on every spinner tick. A level
		// change reverses direction from the current height, even mid-ramp.
		step(level: string | undefined, tasks = 0) {
			const target = 2 * (LEVELS.indexOf(level ?? "") + 1);
			pixels += Math.sign(target - pixels);
			tick++;
			// Ease gusts in and out over up to four ticks. Direction follows
			// the breeze's phase, so a change in task count never flips it.
			const intensity = Math.sqrt(Math.min(tasks, MAX_WIND_TASKS) / MAX_WIND_TASKS);
			strength += Math.max(-0.25, Math.min(0.25, intensity - strength));
			winds[tick % winds.length] = 1.5 * strength * Math.sin(tick * 2 * Math.PI / GUST_TICKS);
		},
		invalidate() { previous = undefined; },
		render(columns: number, terminalRows: number): string[] {
			// Leave room for chat and the editor: allow one row per three lines
			// beyond the first nine, up to all five rows at a 24-line viewport.
			const height = Math.min(pixels, 2 * Math.floor((terminalRows - 9) / 3));
			const { boxWidth } = chooseBox(columns, maxWidth, minMargin);
			if (!Number.isSafeInteger(columns) || !(height > 0) || boxWidth < 24) return [];
			const width = Math.min(boxWidth, MAX_COLUMNS);
			const left = Math.floor((columns - width) / 2);
			const last = previous?.width === width && previous.height === height && previous.left === left ? previous : undefined;
			if (last?.tick === tick) return last.rows;
			if (visibleWidth("▄") !== 1 || visibleWidth("▀") !== 1 || visibleWidth("█") !== 1) return [];
			// Heat can live for at most `height` ticks. Warm up a new viewport or
			// skip straight to recent history after a long gap (at most ten steps).
			const heat = last?.heat ?? new Float32Array(width * height);
			const steps = last && tick > last.tick ? Math.min(height, tick - last.tick) : height;
			for (let t = tick - steps + 1; t <= tick; t++) {
				advance(heat, width, height, t, winds[t % winds.length]);
			}
			const lines = paint(theme, heat, width, left);
			previous = { width, height, left, tick, heat, rows: lines };
			return lines;
		},
	};
}
