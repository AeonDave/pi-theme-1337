import type { CodeCardMetrics, TranscriptStyle } from "./code-card-contract.ts";
import { ROUNDED } from "./frame.ts";
import type { CopyRow, SelectionSnapshot } from "./selection-rows.ts";
import { isImageProtocolLine } from "./width.ts";

// With output padding the outer space precedes the rail and Pi supplies
// the inner gutter. Without it, move that space inside. Same width either way.
export const USER_INSET = 2;

/** Reuse the two blank rows Pi gives sent prompts. Leave the host's wrapped,
 * background-colored Markdown intact, including native fences and links. */
export function frameUserMessage(
	lines: readonly string[], rows: readonly CopyRow[], width: number, padding: number,
	style: TranscriptStyle, metrics: CodeCardMetrics,
): SelectionSnapshot | undefined {
	const last = lines.length - 1;
	if (last < 2 || rows.length !== lines.length || width < 8 ||
		metrics.stripAnsi(lines[0]).trim() || metrics.stripAnsi(lines[last]).trim()) return;
	const margin = padding ? " " : "";
	const gap = padding ? "" : " ";
	const outer = width - 2 * margin.length;
	const { tl, tr, bl, br, h, v } = ROUNDED;
	const rail = style.userBorder(v);
	const left = margin + rail + gap, right = gap + rail + margin;
	const top = margin + style.userBorder(tl + h + " ") + style.label(">") + style.userBorder(" " + h.repeat(outer - 6) + tr) + margin;
	const bottom = margin + style.userBorder(bl + h.repeat(outer - 2) + br) + margin;
	if (metrics.visibleWidth(top) !== width || metrics.visibleWidth(bottom) !== width || metrics.stripAnsi(rail) !== v) return;

	const framed = [top];
	const mapped: CopyRow[] = ["frame"];
	for (let i = 1; i < last; i++) {
		const native = lines[i];
		if (isImageProtocolLine(native)) return;
		const line = left + native + right;
		if (metrics.visibleWidth(line) !== width) return;
		framed.push(line);
		const row = rows[i];
		if (row && row !== "frame") {
			mapped.push({ ...row, left: row.left + USER_INSET });
		} else {
			// Tables, quotes and code keep Pi's visible text, not the new
			// decoration. Never strip a literal rail by searching for it.
			const text = metrics.stripAnsi(native).slice(padding).trimEnd();
			mapped.push({ line: { text, indent: 0 }, left: USER_INSET + padding, start: 0, end: text.length });
		}
	}
	framed.push(bottom);
	mapped.push("frame");
	return { width, lines: framed, rows: mapped };
}
