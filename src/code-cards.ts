import type { Theme } from "@earendil-works/pi-coding-agent";
import type { CodeCard, CodeCardInput, CodeCardRow, TranscriptStyle } from "./code-card-contract.ts";
import { ROUNDED } from "./frame.ts";
import { codePointAtIndex, isLineSeparator, isLoneSurrogate, isUnsafeCodePoint } from "./format.ts";

// Both host slicing and its ANSI style replay scan from the start of the line.
// Bound that work as well as output allocation, including wide Markdown margins.
const BUDGET = 1_000_000;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function safeText(text: string, newline = false): boolean {
	for (let i = 0; i < text.length;) {
		const cp = codePointAtIndex(text, i);
		if (!(newline && cp === 10) && (isUnsafeCodePoint(cp) || isLineSeparator(cp) || isLoneSurrogate(cp))) return false;
		i += cp > 0xffff ? 2 : 1;
	}
	return true;
}

// Fence info wins over the interpreter. No statistical guessing from snippets:
// an untagged fragment without a recognized shebang simply says "code".
const shortNames = new Map([
	["python", "py"], ["javascript", "js"], ["typescript", "ts"], ["powershell", "ps1"],
	["yaml", "yml"], ["ruby", "rb"], ["rust", "rs"], ["csharp", "c#"], ["markdown", "md"],
]);
const aliases = new Map(Array.from(shortNames, ([name, short]) => [short, name]));
aliases.set("python3", "python");
aliases.set("node", "javascript");
aliases.set("pwsh", "powershell");

export function codeCardStyle(theme: Pick<Theme, "fg" | "bold">): TranscriptStyle {
	return {
		border: text => theme.fg("dim", text),
		userBorder: text => theme.fg("accent", text),
		label: text => theme.bold(theme.fg("accent", text)),
	};
}

/** null rejects unsafe info, undefined means plain, unlabelled code. */
function codeLanguage(info: string | undefined, body: string): string | null | undefined {
	if (info !== undefined && (typeof info !== "string" || info.length > 1024 || !safeText(info))) return null;
	const name = info?.trim().split(/\s/, 1)[0]?.toLowerCase();
	if (name) return aliases.get(name) ?? name;
	const interpreter = /^#![ ]*(?:\/[^ /\n]+)*\/(?:env +)?(bash|sh|zsh|python(?:3(?:\.\d+)?)?|node|ruby|perl|pwsh)(?: |\n|$)/.exec(body.slice(0, 256))?.[1];
	if (!interpreter) return;
	return interpreter.startsWith("python") ? "python" : aliases.get(interpreter) ?? interpreter;
}

// Only SGR is presentation. Every other escape stays in the result, so it can
// never equal checked source text and ride into a terminal row unnoticed.
const withoutSgr = (text: string) => text.includes("\x1b") ? text.replace(/\x1b\[[0-9;:]*m/g, "") : text;

/** Pure geometry for a native, already tab-normalized Markdown code token. */
export function buildCodeCard(input: CodeCardInput): CodeCard | undefined {
	const { body, width, paddingX, border, metrics } = input;
	if (!Number.isSafeInteger(width) || !Number.isSafeInteger(paddingX) || paddingX < 0 ||
		width > BUDGET || width - 2 * paddingX < 8 || typeof body !== "string" ||
		body.length > BUDGET || !safeText(body, true)) return;
	const language = codeLanguage(input.language, body);
	if (language === null) return;
	// Pi highlighted this fence under its own tag while the reply streamed. Ask
	// for the same entry when that tag names the language by itself. Do not
	// catch and retry errors in Pi's highlighter through native fallback.
	const tag = input.language;
	const highlighted = input.highlight(body, language && tag === shortNames.get(language) ? tag : language);
	if (!Array.isArray(highlighted) || (highlighted.length + 2) * width > BUDGET) return;
	try {
		const outer = width - 2 * paddingX;
		const inner = outer - 4;
		const source = body.split("\n");
		if (source.length !== highlighted.length) return;
		// Prefer a whole language, then its short alias, then a plain rule.
		const name = language ?? "code";
		const label = metrics.visibleWidth(name) <= outer - 6 ? name : shortNames.get(name) ?? "";
		const labelWidth = metrics.visibleWidth(label);
		const showLabel = labelWidth > 0 && labelWidth <= outer - 6;
		const paint = (text: string, style = border): string | undefined => {
			const styled = style(text);
			if (typeof styled !== "string" || !safeText(text) || withoutSgr(styled) !== text || metrics.stripAnsi(styled) !== text ||
				metrics.visibleWidth(styled) !== metrics.visibleWidth(text)) return undefined;
			return styled;
		};
		const { tl, tr, bl, br, h, v } = ROUNDED;
		const corner = showLabel ? paint(tl + h + " ") : "";
		const caption = showLabel ? paint(label, input.label) : "";
		const rule = paint(showLabel ? " " + h.repeat(outer - labelWidth - 5) + tr : tl + h.repeat(outer - 2) + tr);
		const leftRail = paint(v + " ");
		const rightRail = paint(" " + v);
		const bottom = paint(bl + h.repeat(outer - 2) + br);
		if (corner === undefined || caption === undefined || rule === undefined ||
			leftRail === undefined || rightRail === undefined || bottom === undefined) return;
		const margin = " ".repeat(paddingX);
		const lines: string[] = [];
		const rows: CodeCardRow[] = [];
		let output = 0;
		let work = body.length;
		const add = (row: string, measured = false): boolean => {
			const full = margin + row + margin;
			output += full.length;
			if (output > BUDGET || (!measured && metrics.visibleWidth(full) !== width)) return false;
			lines.push(full);
			return true;
		};
		if (!add(corner + caption + rule)) return;
		let offset = 0;
		for (let n = 0; n < source.length; n++) {
			const original = source[n];
			const hl = highlighted[n];
			if (typeof hl !== "string" || hl.length > BUDGET || withoutSgr(hl) !== original) return undefined;
			// Printable ASCII between measured rails needs no ruler: one cell each.
			const ascii = !/[^\x20-\x7e]/.test(original);
			const lineWidth = ascii ? original.length : metrics.visibleWidth(hl);
			if (!Number.isSafeInteger(lineWidth) || lineWidth < 0) return undefined;
			// Most code fits in one row. Keep the highlighter's exact bytes, including
			// trailing style resets, and avoid slicing or segmenting the line again.
			if (lineWidth <= inner) {
				if (original && !lineWidth) return;
				rows.push({ start: offset, end: offset + original.length });
				if (!add(leftRail + hl + " ".repeat(inner - lineWidth) + rightRail, ascii)) return;
				offset += original.length + 1;
				continue;
			}
			if (work + hl.length * Math.ceil(lineWidth / inner) > BUDGET) return;
			const boundaries = ascii ? undefined : new Set<number>([original.length]);
			if (boundaries) for (const part of graphemes.segment(original)) boundaries.add(part.index);
			let column = 0;
			let consumed = 0;
			do {
				// Strict slices can leave an unused cell before a wide grapheme, so
				// the actual row count can exceed ceil(lineWidth / inner).
				work += hl.length;
				if (work > BUDGET) return undefined;
				const piece = metrics.sliceByColumn(hl, column, inner, true);
				if (typeof piece !== "string" || piece.length > BUDGET) return undefined;
				const plain = withoutSgr(piece);
				if (metrics.stripAnsi(piece) !== plain || !original.startsWith(plain, consumed)) return undefined;
				const cells = metrics.visibleWidth(piece);
				if (!Number.isSafeInteger(cells) || cells < 0 || cells > inner ||
					(consumed < original.length && (plain.length === 0 || cells === 0)) ||
					(boundaries && !boundaries.has(consumed + plain.length))) return undefined;
				rows.push({ start: offset + consumed, end: offset + consumed + plain.length });
				if (!add(leftRail + piece + " ".repeat(inner - cells) + rightRail)) return undefined;
				consumed += plain.length;
				column += cells;
				if (column > lineWidth || (consumed < original.length && column >= lineWidth)) return undefined;
			} while (consumed < original.length);
			if (column !== lineWidth) return undefined;
			offset += original.length + 1;
		}
		if (!add(bottom)) return undefined;
		return { lines, layout: { body, left: paddingX + 2, rows } };
	} catch {
		return undefined;
	}
}
