import type { CodeCardLayout, CodeCardMetrics } from "./code-card-contract.ts";

// A row points into one logical line. A new line, unlike a soft wrap, starts
// a new object (even when two adjacent lines have identical text).
type Line = { text: string; indent: number; original?: string };
type Row = { line: Line; start: number; end: number; left: number };
export type CopyRow = Row | "frame" | undefined;

// Only our mounted editor supplies this method. A widget with similar-looking
// rails (or a replacement editor) is not evidence that a draft was painted.
export const DRAFT_SELECTION = Symbol("pi1337.draftSelection");
export type SelectionSnapshot = { width: number; lines: readonly string[]; rows: readonly CopyRow[] };

/** Align Pi's own visible editor chunks with the public, unexpanded lines.
 * Pi keeps spaces at word wraps and pads with ASCII spaces. Consume only
 * matching source characters, never screen padding or the end cursor cell.
 * Work on copy, not while typing or during spinner repaints. */
export function draftCopyRows(
	source: readonly string[], painted: readonly string[], left: number,
	anchor: { row: number; line: number; start: number },
): CopyRow[] | undefined {
	const rows: CopyRow[] = [];
	let index = anchor.line, start = anchor.start;
	if (!painted[anchor.row] || source[index] === undefined || start < 0 || start > source[index].length) return;
	// A scrolled window may begin partway through a line. Walk back from
	// the painted cursor, never search the draft for a matching substring.
	for (let i = anchor.row - 1; i >= 0; i--) {
		if (start === 0) {
			if (--index < 0) return;
			start = source[index].length;
		}
		const row = painted[i];
		let length = row.length;
		while (length && row[length - 1] === " ") {
			if (source[index][start - 1] === " ") start--;
			length--;
		}
		// If a run of spaces continues offscreen we cannot distinguish
		// its visible suffix from padding. Do not copy any hidden spaces.
		if (i === 0 && length === 0 && start > 0) return;
		start -= length;
		if (start < 0 || !source[index].startsWith(row.slice(0, length), start)) return;
	}
	let line: Line = { text: source[index], indent: 0 };
	for (const [i, row] of painted.entries()) {
		if (i === anchor.row && (index !== anchor.line || start !== anchor.start)) return;
		let end = start;
		while (end - start < row.length && row[end - start] === line.text[end]) end++;
		if ((start === end && line.text.length > 0) || /[^ ]/.test(row.slice(end - start))) return;
		rows.push({ line, start, end, left });
		start = end;
		if (end === line.text.length && i + 1 < painted.length) {
			if (++index >= source.length) return;
			line = { text: source[index], indent: 0 };
			start = 0;
		}
	}
	return rows;
}

function commonIndent(lines: string[]): string {
	let prefix: string | undefined;
	for (const line of lines) {
		if (!line.trim()) continue;
		const spaces = /^[ \t]*/.exec(line)![0];
		if (prefix === undefined) prefix = spaces;
		let i = 0;
		while (i < prefix.length && prefix[i] === spaces[i]) i++;
		prefix = prefix.slice(0, i);
		if (!prefix) break;
	}
	return prefix ?? "";
}

// Match the exact lexed occurrence, never an arbitrary equal-looking block.
// Pi replaces tabs with three spaces before lexing; marked also normalizes CRLF.
// Walk from the start, skipping only whitespace and comments removed by Pi.
export function tabbedSource(source: string, tokens: readonly { raw: string }[]) {
	if (!source.includes("\t")) return;
	const text = source.replace(/\r\n?/g, "\n");
	let at = 0;
	function match(raw: string, pos: number): number {
		if (text.startsWith(raw, pos)) return pos + raw.length;
		for (let i = 0; i < raw.length;) {
			const ch = text[pos++];
			const part = ch === "\t" ? "   " : ch;
			if (!part || !raw.startsWith(part, i)) return -1;
			i += part.length;
		}
		return pos;
	}
	// A lexer can consume a duplicate link definition without a token.
	// At the first unknown gap, align the uninterrupted suffix from EOF once.
	// Never search inside the gap or guess which of two identical fences won.
	let resume = 0;
	function alignSuffix(index: number, floor: number) {
		let pos = text.length;
		resume = tokens.length;
		for (let i = tokens.length - 1; i >= index; i--) {
			const raw = tokens[i].raw;
			for (let end = raw.length; end > 0;) {
				if (pos <= floor) return;
				const ch = text[--pos];
				const part = ch === "\t" ? "   " : ch;
				end -= part.length;
				if (end < 0 || !raw.startsWith(part, end)) return;
			}
			at = pos;
			resume = i;
		}
	}
	return (index: number, layout?: CodeCardLayout): string | undefined => {
		if (index < resume || at < 0) return;
		const raw = tokens[index].raw;
		// Match a retained HTML token (including its tabs) before looking for
		// comments. Never search for code inside a removed comment.
		let start = at;
		while ((at = match(raw, start)) < 0) {
			let pos = start;
			while (text[pos] === " " || text[pos] === "\t") pos++;
			if (text.startsWith("<!--", pos)) {
				const end = text.indexOf("-->", pos + 4);
				if (end < 0) return;
				start = end + 3;
			} else if (text[pos] === "\n") start = pos + 1;
			else {
				alignSuffix(index, start);
				if (index < resume) return;
				start = at;
			}
		}
		if (!layout) return;
		const fence = text.slice(start, at).replace(/\n$/, "");
		const body = fence.slice(fence.indexOf("\n") + 1, fence.lastIndexOf("\n"));
		if (!body.includes("\t")) return;
		const original = body.split("\n");
		const expected = layout.body.split("\n");
		if (original.length !== expected.length) return;
		for (let i = 0; i < original.length; i++) {
			// Indented fences can remove up to three spaces from each code line,
			// including part of an expanded tab. Verify every remaining character.
			const expanded = original[i].replace(/\t/g, "   ");
			const skip = expanded.length - expected[i].length;
			if (skip < 0 || skip > 3 || expanded !== " ".repeat(skip) + expected[i]) return;
			if (skip) original[i] = sliceTabs(original[i], skip, expanded.length);
		}
		return original.join("\n");
	};
}

/** Geometry is produced by buildCodeCard in this render, not inferred from rails. */
export function cardCopyRows(layout: CodeCardLayout, original: string): CopyRow[] {
	const raw = original.split("\n");
	const margin = commonIndent(raw);
	const rows: CopyRow[] = ["frame"];
	const indent = margin.replace(/\t/g, "   ").length;
	let offset = 0, index = 0, previousEnd = -1;
	let line: Line | undefined;
	for (const row of layout.rows) {
		if (!line || row.start > previousEnd) {
			const source = raw[index++];
			const text = source.replace(/\t/g, "   ");
			line = { text, indent: source.trim() ? indent : 0, original: text === source ? undefined : source };
			offset = row.start;
		}
		rows.push({ line, start: row.start - offset, end: row.end - offset, left: layout.left });
		previousEnd = row.end;
	}
	rows.push("frame");
	return rows;
}

/** Zero-width mark the off-screen layout puts after each quote border it draws. */
export const RAIL_END = "\x1b_1337:rail\x07";

/** Align Pi's wrapped rows with the same block laid out without a width limit.
 * Both show the same markers and visible text, not Markdown delimiters. A wrap
 * only drops whitespace and repeats the block's prefix: indentation, quote rails. */
export function proseCopyRows(logical: readonly string[], painted: readonly string[], padding: number, metrics: CodeCardMetrics): CopyRow[] | undefined {
	const rows: CopyRow[] = [];
	for (const styled of logical) for (const text of metrics.stripAnsi(styled).split(/\r\n?|\n/)) {
		const line: Line = { text, indent: 0 };
		const end = text.trimEnd().length;
		const first = rows.length;
		let cursor = 0;
		do {
			if (rows.length === painted.length) return;
			const plain = metrics.stripAnsi(painted[rows.length]).trimEnd();
			let left = padding;
			if (rows.length > first) {
				// Only marked rails are decoration; any other belongs to the text.
				// An empty, style-only row can precede a long word and consumes nothing.
				const mark = painted[rows.length].lastIndexOf(RAIL_END);
				left = indentOf(plain, mark < 0 ? 0 : metrics.stripAnsi(painted[rows.length].slice(0, mark)).length);
				// The wrap dropped whitespace up to where this row starts, which may be whitespace too.
				const row = plain.slice(left);
				while (cursor < end && /\s/.test(text[cursor]) && !text.startsWith(row, cursor)) cursor++;
				if (!text.startsWith(row, cursor)) return;
			} else if (!text.startsWith(plain.slice(padding)) || plain.slice(0, padding).trim()) return;
			const start = cursor;
			cursor += Math.max(0, plain.length - left);
			rows.push({ line, start, end: cursor, left });
		} while (cursor < end);
	}
	return rows.length === painted.length ? rows : undefined;
}

function indentOf(text: string, at: number): number {
	while (text[at] === " ") at++;
	return at;
}

// Keep whole tabs as tabs; a gesture ending inside one selects just its cells.
function sliceTabs(source: string, start: number, end: number): string {
	let at = 0, text = "";
	for (let i = 0; i < source.length && at < end; i++) {
		const next = at + (source[i] === "\t" ? 3 : 1);
		const length = Math.min(next, end) - Math.max(at, start);
		if (length > 0) text += length === next - at ? source[i] : " ".repeat(length);
		at = next;
	}
	return text;
}

// Endpoints are UTF-16 offsets into the two displayed rows, not columns.
// Both the code rails and the alignment prefixes are single-unit characters.
export function copyInterval(rows: readonly CopyRow[], from: number, to: number): string | undefined {
	const offset = (row: Row, at: number) => Math.min(row.end, row.start + Math.max(0, at - row.left));
	const pieces: string[] = [];
	const last = rows.length - 1;
	for (let i = 0; i <= last; i++) {
		const row = rows[i];
		if (!row) return;
		if (row === "frame") continue;
		const { line } = row;
		let start = i === 0 ? offset(row, from) : row.start;
		let tail = row;
		while (i < last) {
			const next = rows[i + 1];
			if (!next || next === "frame" || next.line !== line) break;
			tail = next;
			i++;
		}
		const end = i === last ? offset(tail, to) : tail.end;
		start = Math.max(start, line.indent);
		pieces.push(line.original ? sliceTabs(line.original, start, end) : line.text.slice(start, end));
	}
	return pieces.join("\n");
}
