/**
 * Pure compact startup header for the 1337 theme package.
 *
 * The caller supplies the live palette's foreground colorizer and the current
 * workspace. This module owns no Pi state and uses the same terminal ruler and
 * centered cap geometry as the framed editor.
 */

import { sanitizeInlineText, shortCwd } from "./format.ts";
import { chooseBox, truncateToWidth, visibleWidth } from "./width.ts";

export type HeaderColorRole = "accent" | "muted" | "dim";

export interface HeaderOptions {
	/** Terminal width in columns. */
	width: number;
	/** Same outer cap used by the framed editor. */
	maxWidth?: number;
	/** Minimum side margin before the editor's narrow-width fallback. */
	minMargin?: number;
	/** Current theme/palette name (for example, `1337-neon`). */
	palette: string;
	/** Current working directory. */
	cwd: string;
	/** Semantic theme foreground colorizer, typically `theme.fg`. */
	fg: (role: HeaderColorRole, text: string) => string;
}

const DEFAULT_MAX_WIDTH = 100;
const DEFAULT_MIN_MARGIN = 2;
const BRAND = "1337";
const SEPARATOR = " · ";
const MIN_LABEL_WIDTH = 3;
const MIN_PATH_WIDTH = 3;

interface HeaderLineParts {
	brand: string;
	palette?: string;
	cwd?: string;
}

/** Turn the internal theme id into a short, readable palette label. */
function shortPaletteLabel(value: string): string {
	const safe = sanitizeInlineText(value);
	if (!safe) return "";
	const name = safe.replace(/^1337(?:[-\s]+)?/i, "").trim();
	if (!name) return "PHOSPHOR";
	const normalized = name.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
	if (/^cyberpunk 2077 edgerunner$/i.test(normalized)) return "EDGERUNNER";
	return truncateToWidth(normalized.toUpperCase(), 24);
}

/** Prefer a whole path, then a visible final path segment; never split a filename. */
function fitPath(path: string, width: number): string {
	if (!path || width <= 0) return "";
	if (visibleWidth(path) <= width) return path;
	const basename = path.split("/").filter(Boolean).at(-1) ?? "";
	if (!basename) return "";
	const tail = `…/${basename}`;
	if (visibleWidth(tail) <= width) return tail;
	return visibleWidth(basename) <= width ? basename : "";
}

function paletteAndPathLine(width: number, palette: string, cwd: string): HeaderLineParts {
	const base = `${BRAND}${SEPARATOR}`;
	const baseWidth = visibleWidth(base);
	const separatorWidth = visibleWidth(SEPARATOR);

	if (palette && cwd) {
		// First keep both details whole, abbreviating only the path when needed.
		const fullPalettePrefix = `${base}${palette}${SEPARATOR}`;
		const fullPalettePath = fitPath(cwd, width - visibleWidth(fullPalettePrefix));
		if (fullPalettePath) return { brand: BRAND, palette, cwd: fullPalettePath };

		// On smaller terminals, let the palette label shorten before dropping the
		// workspace. Retain enough room for a useful path tail.
		const pathBudget = Math.min(8, visibleWidth(cwd));
		const paletteBudget = width - baseWidth - separatorWidth - pathBudget;
		if (paletteBudget >= MIN_LABEL_WIDTH && pathBudget >= MIN_PATH_WIDTH) {
			const compactPalette = truncateToWidth(palette, paletteBudget);
			const compactPath = fitPath(cwd, pathBudget);
			if (visibleWidth(compactPalette) >= MIN_LABEL_WIDTH && compactPath) {
				return { brand: BRAND, palette: compactPalette, cwd: compactPath };
			}
		}
	}

	if (palette) {
		const paletteBudget = width - baseWidth;
		if (visibleWidth(palette) <= paletteBudget) return { brand: BRAND, palette };
		if (paletteBudget >= MIN_LABEL_WIDTH) {
			return { brand: BRAND, palette: truncateToWidth(palette, paletteBudget) };
		}
	}

	if (cwd) {
		const compactPath = fitPath(cwd, width - baseWidth);
		if (compactPath) return { brand: BRAND, cwd: compactPath };
	}

	if (visibleWidth(BRAND) <= width) return { brand: BRAND };
	return { brand: truncateToWidth(BRAND, width) };
}

function commandHint(width: number): string {
	const both = `/theme-1337${SEPARATOR}/settings`;
	if (visibleWidth(both) <= width) return both;
	if (visibleWidth("/theme-1337") <= width) return "/theme-1337";
	if (visibleWidth("/settings") <= width) return "/settings";
	return "";
}

/**
 * Render a vibrant, compact 1–2 line startup header. Dynamic palette/path text
 * is sanitized before formatting, and each line is bounded by the editor's
 * centered box geometry so even very narrow terminals cannot overflow.
 */
export function renderHeader(options: HeaderOptions): string[] {
	const rawWidth = Number.isFinite(options.width) ? Math.max(0, Math.floor(options.width)) : 0;
	if (rawWidth === 0) return [];
	const maxWidth = options.maxWidth === Number.POSITIVE_INFINITY
		? Number.POSITIVE_INFINITY
		: Number.isFinite(options.maxWidth)
			? Math.max(1, Math.floor(options.maxWidth!))
			: DEFAULT_MAX_WIDTH;
	const minMargin = Number.isFinite(options.minMargin) ? Math.max(0, Math.floor(options.minMargin!)) : DEFAULT_MIN_MARGIN;
	const geometry = chooseBox(rawWidth, maxWidth, minMargin);
	const inset = geometry.boxWidth >= 28 ? 2 : geometry.boxWidth >= 12 ? 1 : 0;
	const contentWidth = Math.max(1, geometry.boxWidth - inset);
	const leftPad = " ".repeat(geometry.leftMargin + inset);
	const palette = shortPaletteLabel(typeof options.palette === "string" ? options.palette : "");
	const cwd = typeof options.cwd === "string" ? shortCwd(options.cwd) : "";
	const brandLine = paletteAndPathLine(contentWidth, palette, cwd);
	const coloredBrandLine = [
		options.fg("accent", brandLine.brand),
		brandLine.palette ? `${options.fg("dim", SEPARATOR)}${options.fg("muted", brandLine.palette)}` : "",
		brandLine.cwd ? `${options.fg("dim", SEPARATOR)}${options.fg("dim", brandLine.cwd)}` : "",
	].join("");
	const lines = [
		`${leftPad}${coloredBrandLine}`,
	];
	const hint = commandHint(contentWidth);
	if (hint) {
		const commands = hint.split(SEPARATOR);
		const coloredHint = commands.length === 2
			? `${options.fg("muted", commands[0])}${options.fg("dim", SEPARATOR)}${options.fg("muted", commands[1])}`
			: options.fg("muted", hint);
		lines.push(`${leftPad}${coloredHint}`);
	}
	return lines;
}
