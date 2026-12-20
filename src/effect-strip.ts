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

// Optional generated, single-column text at the left of each row (top first).
type StripFrame = Pixel | { pixel: Pixel; labels: { text: string; fg: Color }[] };

export interface StripSource {
	step(tasks: number, height: number, tick: number): void;
	frame(width: number, height: number, tick: number, loss: number): StripFrame;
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
function paint(theme: Pick<Theme, "style">, frame: StripFrame, width: number, left: number, height: number, loss: number, backdrop?: Color): string[] {
	const rows: string[] = [];
	const visible = Math.ceil(height * (1 - loss));
	const pixel = typeof frame === "function" ? frame : frame.pixel;
	const labels = typeof frame === "function" ? undefined : frame.labels;
	for (let y = 2 * Math.floor((visible - 1) / 2); y >= 0; y -= 2) {
		const topAt = (x: number) => y + 1 < visible ? pixel(x, y + 1) : undefined;
		const label = labels?.[rows.length];
		let lit = !!label;
		let line = " ".repeat(left);
		const startColumn = label ? visibleWidth(label.text) : 0;
		if (label) {
			if (startColumn > width) return EMPTY;
			line += theme.style(label.text, { fg: label.fg, bg: backdrop });
		}
		for (let x = startColumn; x < width;) {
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
	// Check eligibility before asking the host to measure any dock siblings.
	const desiredRows = (columns: number, terminalRows: number, elapsed = 0) => {
		if (!pixels || elapsed >= FADE_MS || !Number.isSafeInteger(columns) || chooseBox(columns, maxWidth, minMargin).boxWidth < 24) return 0;
		return Math.max(0, Math.min(Math.ceil(pixels / 2), Math.floor((terminalRows - 9) / 3)));
	};
	let previous: { width: number; height: number; left: number; loss: number; rows: string[] } | undefined;
	return {
		step(level: string | undefined, tasks = 0) {
			const target = 2 * (LEVELS.indexOf(level ?? "") + 1);
			pixels += Math.sign(target - pixels);
			tick++;
			source.step(tasks, pixels, tick);
			previous = undefined;
		},
		desiredRows,
		invalidate() { previous = undefined; },
		render(columns: number, terminalRows: number, elapsed = 0, availableRows = Infinity): string[] {
			// Recompose at the smaller height rather than cutting off HUD labels or flame bases.
			const height = Math.min(pixels, 2 * desiredRows(columns, terminalRows, elapsed), 2 * Math.floor(availableRows));
			if (!(height > 0)) return EMPTY;
			const loss = Math.floor(Math.max(0, elapsed) * FADE_STEPS / FADE_MS) / FADE_STEPS;
			const { boxWidth } = chooseBox(columns, maxWidth, minMargin);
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
