import { methodHook } from "./code-card-hook.ts";
import type { CodeCardMetrics } from "./code-card-contract.ts";
import { copyInterval, type CopyRow } from "./selection-rows.ts";

// Private fullscreen layout, checked against each live selection. Pi owns
// the mouse gestures and clipboard. This adapter can only filter their text.
type Component = {
	children?: readonly Component[];
	childLines?: { children: readonly Component[]; parts: readonly (readonly string[])[]; lines: readonly string[] };
	cachedLines?: readonly string[];
	cachedWidth?: number;
	cachedText?: string;
	text?: string;
};
type Box = {
	component: Component; rect: { width: number; height: number }; children: readonly Box[];
	scrollView?: object; scrollContentLines?: readonly string[];
};
type Point = { scrollView?: object; row: number };
type Bounds = { start: Point; end: Point };
type Screen = Component & {
	currentLayout?: { root: Box };
	implicitDocument: Component;
	getSelectionBounds(): Bounds | undefined;
	getSelectionColumns(line: string, row: number, bounds: Bounds): { start: number; end: number };
	getActiveSelectionText(): string | undefined;
};
type Snapshot = { width: number; lines: readonly string[]; rows: readonly CopyRow[] };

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
function extract(screen: Screen, snapshots: WeakMap<Component, Snapshot>, metrics: CodeCardMetrics, native: string): string | undefined {
	const bounds = screen.getSelectionBounds();
	if (!bounds || !screen.currentLayout || !bounds.start.scrollView || bounds.start.scrollView !== bounds.end.scrollView) return;
	const box = findBox(screen.currentLayout.root, bounds.start.scrollView);
	const lines = box?.scrollContentLines;
	const document = box?.children[0];
	const first = bounds.start.row, last = bounds.end.row;
	if (!Array.isArray(lines) || !document?.component || document.rect.height !== lines.length ||
		!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first ||
		last >= lines.length || last - first > native.length) return;
	const width = document.rect.width;
	const component = document.component === screen.implicitDocument ? screen : document.component;
	// Compose just the selected range. A spacer between replies, or an
	// unrelated tool row, must not make adjacent cards fall back to cell copy.
	const rows: CopyRow[] = new Array(last - first + 1);
	function visit(node: Component, base: number, height: number): boolean {
		const map = snapshots.get(node);
		if (map) {
			if (map.lines !== node.cachedLines || map.width !== width || map.width !== node.cachedWidth ||
				node.text !== node.cachedText || map.lines.length !== height) return false;
			const low = Math.max(first, base), high = Math.min(last, base + height - 1);
			// AssistantMessageComponent can add zero-width OSC 133 zones.
			for (let i = low; i <= high; i++) {
				const current = lines![i], saved = map.lines[i - base];
				if (current !== saved && current.replace(/^(?:\x1b\]133;[ABC]\x07)+/, "") !== saved) return false;
			}
			for (let i = low; i <= high; i++) rows[i - first] = map.rows[i - base];
			return true;
		}
		const layout = node.childLines;
		const children = node.children;
		// Leaves and padded boxes are opaque; use their native cells.
		if (!layout || !children || layout.lines.length !== height) return true;
		if (layout.children.length !== children.length || layout.parts.length !== children.length) return false;
		for (let i = 0; i < layout.parts.length && base <= last; i++) {
			if (layout.children[i] !== children[i]) return false;
			const count = layout.parts[i].length;
			if (count && base + count > first && !visit(layout.children[i], base, count)) return false;
			base += count;
		}
		return true;
	}
	if (!visit(component, 0, lines.length) || !rows.some(Boolean)) return;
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
	return at === native.length ? copyInterval(rows, start, end) : undefined;
}

export function createMouseCopy(metrics: CodeCardMetrics, current: () => unknown) {
	let snapshots = new WeakMap<Component, Snapshot>();
	const hook = methodHook<Screen, [], string | undefined>();
	return {
		remember(component: Component, snapshot: Snapshot) { snapshots.set(component, snapshot); },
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
				if (!original || typeof original !== "string") return original;
				try {
					// The host supplies a stable proxy even when renderers switch.
					if (this.currentLayout && this.currentLayout === (current() as Screen | undefined)?.currentLayout) {
						const text = extract(this, snapshots, metrics, original);
						// A frame-only drag must still count as a selection. Otherwise
						// Pi's manual copy command can copy the entire last reply.
						if (text) return text;
					}
				} catch { /* Unknown host/layout: preserve Pi's own selection. */ }
				return original;
			});
		},
		disable() {
			snapshots = new WeakMap();
			hook.disable();
		},
	};
}
