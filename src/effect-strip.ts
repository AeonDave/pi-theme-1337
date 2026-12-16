import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Color } from "@earendil-works/pi-tui";
import { chooseBox, visibleWidth } from "./width.ts";

const LEVELS = ["low", "medium", "high", "xhigh", "max"];
export const MAX_EFFECT_COLUMNS = 240;
const FADE_MS = 480;
const FADE_STEPS = 12;
const EMPTY: string[] = [];

/** Bottom-up half-cell coordinates. No color means the terminal backdrop. */
type Pixel = (x: number, y: number) => Color | undefined;

export interface StripSource {
	step(tasks: number, height: number, tick: number): void;
	frame(width: number, height: number, tick: number, loss: number): Pixel;
}

export function rgb(value: number): Color {
	return { kind: "rgb", r: value >> 16, g: (value >> 8) & 255, b: value & 255 };
}

/** Replay a tick after a resize without consuming fresh randomness on repaint. */
export function tickRandom(tick: number) {
	let seed = Math.imul(tick, 0x9e3779b1);
	return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000);
}

// Run-length encode adjacent equal color pairs, keeping the tint in every gap.
function paint(theme: Pick<Theme, "style">, pixel: Pixel, width: number, left: number, height: number, loss: number, backdrop?: Color): string[] {
	const rows: string[] = [];
	const visible = Math.ceil(height * (1 - loss));
	for (let y = 2 * Math.floor((visible - 1) / 2); y >= 0; y -= 2) {
		const topAt = (x: number) => y + 1 < visible ? pixel(x, y + 1) : undefined;
		let lit = false;
		let line = " ".repeat(left);
		for (let x = 0; x < width;) {
			const top = topAt(x);
			const bottom = pixel(x, y);
			if (top || bottom) lit = true;
			const start = x++;
			while (x < width && topAt(x) === top && pixel(x, y) === bottom) x++;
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

/** One half-cell per spinner tick. Geometry and cooling are independent of the simulation. */
export function createEffectStrip(theme: Pick<Theme, "style">, maxWidth: number, minMargin: number, source: StripSource, backdrop?: Color) {
	let tick = 0;
	let pixels = 0;
	let previous: { width: number; height: number; left: number; loss: number; rows: string[] } | undefined;
	return {
		step(level: string | undefined, tasks = 0) {
			const target = 2 * (LEVELS.indexOf(level ?? "") + 1);
			pixels += Math.sign(target - pixels);
			tick++;
			source.step(tasks, pixels, tick);
			previous = undefined;
		},
		invalidate() { previous = undefined; },
		render(columns: number, terminalRows: number, elapsed = 0): string[] {
			if (elapsed >= FADE_MS) return EMPTY;
			const loss = Math.floor(Math.max(0, elapsed) * FADE_STEPS / FADE_MS) / FADE_STEPS;
			// Leave room for chat and the editor: one row per three lines beyond nine.
			const height = Math.min(pixels, 2 * Math.floor((terminalRows - 9) / 3));
			const { boxWidth } = chooseBox(columns, maxWidth, minMargin);
			if (!Number.isSafeInteger(columns) || !(height > 0) || boxWidth < 24) return EMPTY;
			const width = Math.min(boxWidth, MAX_EFFECT_COLUMNS);
			const left = Math.floor((columns - width) / 2);
			if (previous?.width === width && previous.height === height && previous.left === left && previous.loss === loss) return previous.rows;
			if (visibleWidth("▄") !== 1 || visibleWidth("▀") !== 1 || visibleWidth("█") !== 1) return EMPTY;
			const rows = paint(theme, source.frame(width, height, tick, loss), width, left, height, loss, backdrop);
			previous = { width, height, left, loss, rows };
			return rows;
		},
	};
}
