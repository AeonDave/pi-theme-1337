import { copyInterval, type CopyMetrics, type CopyRow } from "./selection-rows.ts";

// Pi 1.10.0 private layout fields. Keep this adapter behind the same version
// gate as the Markdown renderer. No clipboard access or replacement mouse UI.
type Component = {
	children?: Component[];
	childLines?: { children: Component[]; parts: string[][]; lines: string[] };
	cachedLines?: string[];
	cachedWidth?: number;
	cachedText?: string;
	text?: string;
};
type Box = { component: Component; children: Box[]; scrollView?: object; scrollContentLines?: string[] };
type Point = { scrollView?: object; row: number };
type Bounds = { start: Point; end: Point };
type Screen = Component & {
	currentLayout?: { root: Box };
	implicitDocument: Component;
	getSelectionBounds(): Bounds | undefined;
	getSelectionColumns(line: string, row: number, bounds: Bounds): { start: number; end: number };
	getActiveSelectionText(): string | undefined;
};
type Snapshot = { text: string; width: number; lines: readonly string[]; rows: readonly CopyRow[] };

function findBox(box: Box, scroll: object): Box | undefined {
	if (box.scrollView === scroll) return box;
	for (const child of box.children) {
		const match = findBox(child, scroll);
		if (match) return match;
	}
}

/** Resolve by occurrence, not by text: equal-looking messages may wrap at
 * different source boundaries. Scroll coordinates already include scrollTop. */
function extract(screen: Screen, snapshots: WeakMap<Component, Snapshot>, metrics: CopyMetrics): string | undefined {
	const bounds = screen.getSelectionBounds();
	if (!bounds || !screen.currentLayout || !bounds.start.scrollView || bounds.start.scrollView !== bounds.end.scrollView) return;
	const box = findBox(screen.currentLayout.root, bounds.start.scrollView);
	const lines = box?.scrollContentLines;
	let component = box?.children[0]?.component;
	const first = bounds.start.row, last = bounds.end.row;
	if (!lines || !component || !Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last < first || last >= lines.length) return;
	if (component === screen.implicitDocument) component = screen;
	// Compose just the selected range. A spacer between replies, or an
	// unrelated tool row, must not make adjacent cards fall back to cell copy.
	const rows: CopyRow[] = new Array(last - first + 1);
	function visit(node: Component, base: number, height: number) {
		const map = snapshots.get(node);
		if (map) {
			if (map.lines !== node.cachedLines || map.width !== node.cachedWidth || map.text !== node.text ||
				map.text !== node.cachedText || map.lines.length !== height) return;
			const low = Math.max(first, base), high = Math.min(last, base + height - 1);
			// AssistantMessageComponent can add zero-width OSC 133 zones.
			for (let i = low; i <= high; i++) {
				if (metrics.stripAnsi(lines![i]) !== metrics.stripAnsi(map.lines[i - base])) return;
			}
			for (let i = low; i <= high; i++) rows[i - first] = map.rows[i - base];
			return;
		}
		const layout = node.childLines;
		if (!layout || layout.lines.length !== height || layout.children.length !== node.children?.length ||
			layout.parts.length !== layout.children.length || layout.children.some((c, i) => c !== node.children![i])) return;
		for (let i = 0; i < layout.parts.length && base <= last; i++) {
			const count = layout.parts[i].length;
			if (count && base + count > first) visit(layout.children[i], base, count);
			base += count;
		}
	}
	visit(component, 0, lines.length);
	if (!rows.some(Boolean)) return;
	const start = screen.getSelectionColumns(lines[first], first, bounds).start;
	const end = screen.getSelectionColumns(lines[last], last, bounds).end;
	// Unowned rows keep Pi's visible content and trimEnd policy. Give each
	// its own logical line so we never join unknown boundaries.
	for (let i = 0; i < rows.length; i++) {
		if (rows[i]) continue;
		const text = metrics.stripAnsi(lines[first + i]).trimEnd();
		rows[i] = { line: { text, indent: 0 }, start: 0, end: text.length, left: 0 };
	}
	return copyInterval(rows, 0, rows.length - 1, start, end, metrics);
}

export function createMouseCopy(metrics: CopyMetrics, current: () => unknown) {
	let snapshots = new WeakMap<Component, Snapshot>();
	let restore: (() => void) | undefined;
	return {
		remember(component: Component, snapshot: Snapshot) { snapshots.set(component, snapshot); },
		enable(ctor: unknown) {
			if (restore || typeof ctor !== "function") return;
			const proto = ctor.prototype as Screen;
			const native = proto?.getActiveSelectionText;
			if (typeof native !== "function" || typeof proto.getSelectionBounds !== "function" || typeof proto.getSelectionColumns !== "function") return;
			let live = true;
			function selected(this: Screen) {
				try {
					// The host supplies a stable proxy even when renderers switch.
					if (live && this.currentLayout && this.currentLayout === (current() as Screen | undefined)?.currentLayout) {
						const text = extract(this, snapshots, metrics);
						if (text !== undefined) return text || undefined;
					}
				} catch { /* Unknown host/layout: preserve Pi's own selection. */ }
				return native.call(this);
			}
			proto.getActiveSelectionText = selected;
			restore = () => {
				live = false;
				if (proto.getActiveSelectionText === selected) proto.getActiveSelectionText = native;
			};
		},
		disable() {
			snapshots = new WeakMap();
			try { restore?.(); } finally { restore = undefined; }
		},
	};
}
