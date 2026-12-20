import type { CodeCard, CodeCardInput, CodeCardRow } from "./code-card-contract.ts";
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

// Only SGR is presentation. Cursor movement, OSC, malformed escapes and C1
// controls must never ride into a terminal row, even if stripAnsi hides them.
function plainSgr(text: string): string | undefined {
	let plain = "";
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) !== 27) continue;
		plain += text.slice(start, i);
		const match = /^\x1b\[[0-9;:]*m/.exec(text.slice(i));
		if (!match) return undefined;
		i += match[0].length - 1;
		start = i + 1;
	}
	plain += text.slice(start);
	return safeText(plain) ? plain : undefined;
}

/** Pure geometry for a native, already tab-normalized Markdown code token. */
export function buildCodeCard(input: CodeCardInput): CodeCard | undefined {
	try {
		const { body, highlighted, width, paddingX, border, metrics } = input;
		if (typeof body !== "string" || !Array.isArray(highlighted) || !Number.isSafeInteger(width) ||
			!Number.isSafeInteger(paddingX) || paddingX < 0 || width < 0 || width > BUDGET ||
			paddingX > width / 2 || width - 2 * paddingX < 8 || body.length > BUDGET ||
			!safeText(body, true)) return undefined;
		const outer = width - 2 * paddingX;
		const inner = outer - 4;
		const source = body.split("\n");
		if (source.length !== highlighted.length) return undefined;
		const language = input.language || "codice";
		if (typeof language !== "string" || language.length > BUDGET || !safeText(language)) return undefined;
		const name = language.split(/\s/, 1)[0] || "codice";
		const label = metrics.truncateToWidth(name, outer - 6, "");
		const cleanLabel = plainSgr(label);
		if (cleanLabel === undefined || !name.startsWith(cleanLabel) || metrics.stripAnsi(label) !== cleanLabel) return undefined;
		const labelWidth = metrics.visibleWidth(label);
		if (!Number.isSafeInteger(labelWidth) || labelWidth < 0 || labelWidth > outer - 6) return undefined;
		const paint = (text: string): string | undefined => {
			const styled = border(text);
			if (typeof styled !== "string" || plainSgr(styled) !== text || metrics.stripAnsi(styled) !== text ||
				metrics.visibleWidth(styled) !== metrics.visibleWidth(text)) return undefined;
			return styled;
		};
		const header = paint(`╭─ ${label} ${"─".repeat(outer - labelWidth - 5)}╮`);
		// The label may be truncated by a host helper that emits SGR resets.
		// Paint a plain label instead; language names themselves carry no styling.
		const top = header ?? paint(`╭─ ${cleanLabel} ${"─".repeat(outer - labelWidth - 5)}╮`);
		const leftRail = paint("│ ");
		const rightRail = paint(" │");
		const bottom = paint(`╰${"─".repeat(outer - 2)}╯`);
		if (top === undefined || leftRail === undefined || rightRail === undefined || bottom === undefined) return undefined;
		const margin = " ".repeat(paddingX);
		const lines: string[] = [];
		const rows: CodeCardRow[] = [];
		let output = 0;
		let work = body.length;
		const add = (row: string): boolean => {
			const full = margin + row + margin;
			output += full.length;
			if (output > BUDGET || metrics.visibleWidth(full) !== width) return false;
			lines.push(full);
			return true;
		};
		if (!add(top)) return undefined;
		let offset = 0;
		for (let n = 0; n < source.length; n++) {
			const original = source[n];
			const hl = highlighted[n];
			if (typeof hl !== "string" || hl.length > BUDGET || plainSgr(hl) !== original || metrics.stripAnsi(hl) !== original) return undefined;
			const lineWidth = metrics.visibleWidth(hl);
			if (!Number.isSafeInteger(lineWidth) || lineWidth < 0) return undefined;
			work += hl.length * Math.max(1, Math.ceil(lineWidth / inner));
			if (work > BUDGET) return undefined;
			const boundaries = new Set<number>([0, original.length]);
			for (const part of graphemes.segment(original)) boundaries.add(part.index);
			let column = 0;
			let consumed = 0;
			do {
				// Strict slices can leave an unused cell before a wide grapheme, so
				// the actual row count can exceed ceil(lineWidth / inner).
				work += hl.length;
				if (work > BUDGET) return undefined;
				const piece = metrics.sliceByColumn(hl, column, inner, true);
				if (typeof piece !== "string" || piece.length > BUDGET) return undefined;
				const plain = plainSgr(piece);
				if (plain === undefined || metrics.stripAnsi(piece) !== plain || !original.startsWith(plain, consumed)) return undefined;
				const cells = metrics.visibleWidth(piece);
				if (!Number.isSafeInteger(cells) || cells < 0 || cells > inner ||
					(consumed < original.length && (plain.length === 0 || cells === 0)) ||
					!boundaries.has(consumed + plain.length)) return undefined;
				rows.push({ line: lines.length, start: offset + consumed, end: offset + consumed + plain.length, left: paddingX + 2 });
				if (!add(leftRail + piece + " ".repeat(inner - cells) + rightRail)) return undefined;
				consumed += plain.length;
				column += cells;
				if (column > lineWidth || (consumed < original.length && column >= lineWidth)) return undefined;
			} while (consumed < original.length);
			if (column !== lineWidth) return undefined;
			offset += original.length + 1;
		}
		if (!add(bottom)) return undefined;
		return { lines, layout: { version: 1, width, paddingX, body, rows } };
	} catch {
		return undefined;
	}
}
