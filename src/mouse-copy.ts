import { methodHook } from "./code-card-hook.ts";
import type { CodeCardMetrics } from "./code-card-contract.ts";
import { copyInterval, DRAFT_SELECTION, type CopyRow, type SelectionSnapshot as Snapshot } from "./selection-rows.ts";

// Private fullscreen layout, checked against each live selection. Pi owns
// the mouse gestures and clipboard. This adapter can only filter their text.
// Pi keeps a plain nested container as its own layout instead of joining its lines.
type ChildLines = {
	children: readonly Component[]; height: number;
	entries: readonly ({ kind: "lines"; lines: readonly string[] } | { kind: "nested"; childLines: ChildLines })[];
};
type Component = {
	[DRAFT_SELECTION]?(): Snapshot | undefined;
	children?: readonly Component[];
	childLines?: ChildLines;
	cachedLines?: readonly string[];
	cachedWidth?: number;
	cachedText?: string;
	text?: string;
};
type Box = {
	component: Component; rect: { x: number; y: number; width: number; height: number }; children: readonly Box[];
	lines?: readonly string[]; lineOffset?: number;
	scrollView?: object; scrollContentLines?: readonly string[];
};
type Point = { scrollView?: object; row: number };
type Bounds = { start: Point; end: Point };
type Screen = Component & {
	currentLayout?: { root: Box };
	implicitDocument: Component;
	getScreenLines(): string[];
	hasOverlay(): boolean;
	getSelectionBounds(): Bounds | undefined;
	getSelectionColumns(line: string, row: number, bounds: Bounds): { start: number; end: number };
	getActiveSelectionText(): string | undefined;
};

// Use only the host's text path, never a live selection or clipboard. The
// start is inside a wide glyph; the end is an exclusive column boundary.
function probeSelection(proto: Screen): boolean {
	const scrollView = {};
	const line = "a\x1b[32m界\x1b[0mb";
	const screen = Object.create(proto, {
		currentLayout: { value: { root: { scrollView, scrollContentLines: [line] } } },
		// Reverse order also checks that Pi resolves document bounds.
		selectionAnchor: { value: { row: 0, col: 3, boundary: true, scrollView } },
		selectionFocus: { value: { row: 0, col: 2, scrollView } },
	}) as Screen;
	return screen.getActiveSelectionText() === "界";
}

function findBox(box: Box, scroll: object): Box | undefined {
	if (box.scrollView === scroll) return box;
	for (const child of box.children) {
		const match = findBox(child, scroll);
		if (match) return match;
	}
}

/** Resolve by occurrence, not by text: equal-looking messages may wrap at
 * different source boundaries. Scroll coordinates already include scrollTop. */
function transcriptRows(screen: Screen, snapshot: SnapshotReader, bounds: Bounds) {
	const box = findBox(screen.currentLayout!.root, bounds.start.scrollView!);
	const lines = box?.scrollContentLines;
	const document = box?.children[0];
	const first = bounds.start.row, last = bounds.end.row;
	if (!Array.isArray(lines) || !document?.component || document.rect.height !== lines.length || last >= lines.length) return;
	const width = document.rect.width;
	const component = document.component === screen.implicitDocument ? screen : document.component;
	// Compose just the selected range. A spacer between replies, or an
	// unrelated tool row, must not make adjacent cards fall back to cell copy.
	const rows: CopyRow[] = new Array(last - first + 1);
	function visit(node: Component, base: number, height: number, layout = node.childLines): boolean {
		const saved = snapshot(node);
		if (saved) {
			const { native, view: map } = saved;
			if (native !== node.cachedLines || map.width !== width || map.width !== node.cachedWidth ||
				node.text !== node.cachedText || map.lines.length !== height) return false;
			const low = Math.max(first, base), high = Math.min(last, base + height - 1);
			// Pi adds zero-width OSC 133 zones to both message types.
			for (let i = low; i <= high; i++) {
				const current = lines![i], painted = map.lines[i - base];
				if (current !== painted && current.replace(/^(?:\x1b\]133;[ABC]\x07)+/, "") !== painted) return false;
			}
			for (let i = low; i <= high; i++) rows[i - first] = map.rows[i - base];
			return true;
		}
		const children = node.children;
		// Leaves and padded boxes are opaque; use their native cells.
		if (!layout || !children || layout.height !== height) return true;
		if (layout.children.length !== children.length || layout.entries.length !== children.length) return false;
		for (let i = 0; i < layout.entries.length && base <= last; i++) {
			if (layout.children[i] !== children[i]) return false;
			const entry = layout.entries[i];
			const nested = entry.kind === "nested" ? entry.childLines : undefined;
			const count = entry.kind === "nested" ? entry.childLines.height : entry.lines.length;
			if (count && base + count > first && !visit(layout.children[i], base, count, nested)) return false;
			base += count;
		}
		return true;
	}
	if (visit(component, 0, lines.length) && rows.some(Boolean)) return { lines, rows };
}

// Unlike the scrollable transcript, Pi selects the input in screen coordinates.
// Locate the mounted editor container, including the offset Pi uses when it
// clips the dock. Never infer ownership from border glyphs or matching prose.
function draftRows(screen: Screen, bounds: Bounds, metrics: CodeCardMetrics) {
	// Same seven public slots as FramedEditor.effectBudget; the fifth
	// is the editor. The fullscreen viewport puts those slots in its dock.
	if (screen.children?.length !== 7) return;
	const slot = screen.children[4];
	if (slot?.children?.length !== 1 || screen.hasOverlay()) return;
	const box = screen.currentLayout!.root.children[1]?.children.find(child => child.component === slot);
	const first = bounds.start.row, last = bounds.end.row;
	if (!box?.lines || box.rect.x !== 0 || first < box.rect.y || last >= box.rect.y + box.rect.height) return;
	const draft = slot.children[0][DRAFT_SELECTION]?.();
	if (!draft || draft.width !== box.rect.width || draft.lines.length !== box.lines.length) return;
	const lines = screen.getScreenLines();
	const offset = first - box.rect.y + (box.lineOffset ?? 0);
	if (!Number.isSafeInteger(offset) || offset < 0 || offset + last - first >= draft.lines.length) return;
	const rows = draft.rows.slice(offset, offset + last - first + 1);
	if (!rows.some(row => row && row !== "frame")) return;
	for (let i = first; i <= last; i++) {
		const j = offset + i - first;
		if (box.lines[j] !== draft.lines[j] || metrics.stripAnsi(lines[i]) !== metrics.stripAnsi(draft.lines[j])) return;
	}
	return { lines, rows };
}

function extract(screen: Screen, snapshot: SnapshotReader, metrics: CodeCardMetrics, native: string): string | undefined {
	const bounds = screen.getSelectionBounds();
	if (!bounds || !screen.currentLayout || bounds.start.scrollView !== bounds.end.scrollView ||
		(!native && bounds.start.scrollView)) return;
	const first = bounds.start.row, last = bounds.end.row;
	if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last - first > native.length) return;
	const mapped = bounds.start.scrollView ? transcriptRows(screen, snapshot, bounds) : draftRows(screen, bounds, metrics);
	if (!mapped) return;
	const { lines, rows } = mapped;
	// Validate our coordinate interpretation against what Pi actually selected.
	// A changed layout, endpoint policy or another extension's filter wins.
	// Slice styled text first: stripping ANSI can join distinct graphemes.
	let start = 0, end = Infinity, at = 0;
	for (let i = 0; i < rows.length; i++) {
		const line = lines[first + i];
		const cols = screen.getSelectionColumns(line, first + i, bounds);
		const cells = metrics.visibleWidth(line);
		// copyInterval represents one continuous span, not a rectangle.
		if (!Number.isSafeInteger(cols.start) || !Number.isSafeInteger(cols.end) ||
			cols.start < 0 || cols.end < cols.start || cols.end > cells ||
			(i > 0 && cols.start !== 0) || (i < rows.length - 1 && cols.end !== cells)) return;
		const selected = metrics.stripAnsi(metrics.sliceByColumn(line, cols.start, cols.end - cols.start, true));
		const text = selected.trimEnd();
		if (i && native[at++] !== "\n") return;
		if (!native.startsWith(text, at)) return;
		at += text.length;
		if (!rows[i]) {
			// Unknown blocks keep Pi's clipped, trimmed text as a separate line.
			rows[i] = { line: { text, indent: 0 }, start: 0, end: text.length, left: 0 };
		} else {
			if (!i && cols.start) start = metrics.stripAnsi(metrics.sliceByColumn(line, 0, cols.start, true)).length;
			if (i === rows.length - 1) end = (i ? 0 : start) + selected.length;
		}
	}
	if (at !== native.length) return;
	const text = copyInterval(rows, start, end);
	// A card header alone keeps Pi's text. In a draft, keep real indentation
	// even though Pi trims it. For padding and rails alone, "" is still an
	// active selection but causes no write or fallback to the last reply.
	return bounds.start.scrollView && text === "" ? undefined : text;
}

type SnapshotReader = (component: object) => { native: readonly string[]; view: Snapshot } | undefined;

export function createMouseCopy(metrics: CodeCardMetrics, current: () => unknown, snapshot: SnapshotReader) {
	const hook = methodHook<Screen, [], string | undefined>();
	return {
		enable(ctor: unknown, tui: unknown): boolean {
			if (typeof ctor !== "function") return false;
			const proto = ctor.prototype as Screen;
			// Pi's stable TUI proxy exposes the active renderer's prototype.
			// A second module copy or an instance override bypasses our hook.
			if (tui && typeof tui === "object" && "mode" in tui && tui.mode === "fullscreen" &&
				(Object.getPrototypeOf(tui) !== proto || Object.hasOwn(tui, "getActiveSelectionText"))) return false;
			if (typeof proto?.getActiveSelectionText !== "function" || typeof proto.getSelectionBounds !== "function" ||
				typeof proto.getSelectionColumns !== "function") return false;
			return hook.enable(proto, "getActiveSelectionText", () => probeSelection(proto), native => function () {
				const original = native.call(this);
				if (original !== undefined && typeof original !== "string") return original;
				try {
					// The host supplies a stable proxy even when renderers switch.
					if (this.currentLayout && this.currentLayout === (current() as Screen | undefined)?.currentLayout) {
						return extract(this, snapshot, metrics, original ?? "") ?? original;
					}
				} catch { /* Unknown host/layout: preserve Pi's own selection. */ }
				return original;
			});
		},
		disable: hook.disable,
	};
}
