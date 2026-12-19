import type { CodeCardLayout, CodeCardMetrics } from "./code-card-contract.ts";

// A row points into one logical line. A new line, unlike a soft wrap, starts
// a new object (even when two adjacent lines have identical text).
type Line = { text: string; indent: number; original?: string };
type Row = { line: Line; start: number; end: number; left: number };
export type CopyRow = Row | "frame" | undefined;
export type CopyMetrics = Pick<CodeCardMetrics, "visibleWidth" | "stripAnsi" | "sliceByColumn">;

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
		rows.push({ line, start: row.start - offset, end: row.end - offset, left: row.left });
		previousEnd = row.end;
	}
	rows.push("frame");
	return rows;
}

/** Match the host's actual wrapped rows to its pre-wrap, already formatted
 * text. This preserves inline styles' visible text, not Markdown delimiters.
 * Pi can consume spaces at a break; recover them from the logical line. */
export function proseCopyRows(logical: string[], painted: readonly string[], padding: number, metrics: CopyMetrics, list = false): CopyRow[] | undefined {
	const rows: CopyRow[] = [];
	for (const styled of logical) {
		// Lists are wrapped once inside renderList. Preserve the actual marker
		// on the first row but not its alignment spaces on continuations.
		const marker = list ? /^(?:[-+*]|\d+[.)]) (?:\[[ xX]\] )?/.exec(
			metrics.stripAnsi(painted[rows.length] ?? "").slice(padding),
		)?.[0] : "";
		if (marker === undefined) return;
		let left = padding;
		for (const text of (marker + metrics.stripAnsi(styled)).split(/\r\n?|\n/)) {
			const line: Line = { text, indent: 0 };
			let cursor = 0;
			const end = text.trimEnd().length;
			do {
				const rendered = painted[rows.length];
				if (rendered === undefined) return;
				const plain = metrics.stripAnsi(rendered);
				if (!plain.startsWith(" ".repeat(left))) return;
				const piece = plain.slice(left).trimEnd();
				if (cursor && !text.startsWith(piece, cursor)) {
					while (cursor < text.length && /\s/.test(text[cursor])) cursor++;
				}
				if (!text.startsWith(piece, cursor)) return;
				const start = cursor;
				cursor += piece.length;
				rows.push({ line, start, end: cursor, left });
				left = padding + marker.length;
				if (!piece.length && cursor < end) return;
			} while (cursor < end);
		}
	}
	return rows.length === painted.length ? rows : undefined;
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

// Pi has already rounded mouse endpoints to grapheme boundaries. Convert the
// two cell columns to offsets only at the ends, never slice intermediate rows.
export function copyInterval(rows: readonly CopyRow[], first: number, last: number, startColumn: number, endColumn: number, metrics: CopyMetrics): string | undefined {
	const pieces: string[] = [];
	for (let i = first; i <= last; i++) {
		const row = rows[i];
		if (!row) return;
		if (row === "frame") continue;
		const { line } = row;
		const offset = (part: Row, column: number) => part.start + metrics.sliceByColumn(
			line.text.slice(part.start, part.end), 0, Math.max(0, column - part.left), true,
		).length;
		let start = i === first ? offset(row, startColumn) : row.start;
		let tail = row;
		while (i < last) {
			const next = rows[i + 1];
			if (!next || next === "frame" || next.line !== line) break;
			tail = next;
			i++;
		}
		const end = i === last ? offset(tail, endColumn) : tail.end;
		start = Math.max(start, line.indent);
		pieces.push(line.original ? sliceTabs(line.original, start, end) : line.text.slice(start, end));
	}
	return pieces.join("\n");
}
