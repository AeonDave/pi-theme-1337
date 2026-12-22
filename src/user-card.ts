import type { CodeCardMetrics, TranscriptStyle } from "./code-card-contract.ts";
import { ROUNDED } from "./frame.ts";
import { isImageProtocolLine } from "./width.ts";

// With output padding the outer space precedes the rail and Pi supplies
// the inner gutter. Without it, move that space inside. Same width either way.
export const USER_INSET = 2;

/** Reuse the two blank rows Pi gives sent prompts. Leave the host's wrapped,
 * background-colored Markdown intact, including native fences and links. */
export function frameUserMessage(
	lines: readonly string[], width: number, padding: number, style: TranscriptStyle, metrics: CodeCardMetrics,
): string[] | undefined {
	const last = lines.length - 1;
	if (last < 2 || width < 8 || metrics.stripAnsi(lines[0]).trim() || metrics.stripAnsi(lines[last]).trim()) return;
	const margin = padding ? " " : "";
	const gap = padding ? "" : " ";
	const outer = width - 2 * margin.length;
	const { tl, tr, bl, br, h, v } = ROUNDED;
	const rail = style.userBorder(v);
	const left = margin + rail + gap, right = gap + rail + margin;
	const framed = [margin + style.userBorder(tl + h + " ") + style.label(">") + style.userBorder(" " + h.repeat(outer - 6) + tr) + margin];
	for (const native of lines.slice(1, last)) {
		if (isImageProtocolLine(native)) return;
		framed.push(left + native + right);
	}
	framed.push(margin + style.userBorder(bl + h.repeat(outer - 2) + br) + margin);
	return framed.every(line => metrics.visibleWidth(line) === width) ? framed : undefined;
}
