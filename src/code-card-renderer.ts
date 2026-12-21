import type { DefaultTextStyle, Markdown, MarkdownOptions, MarkdownTheme } from "@earendil-works/pi-tui";
import type { CodeCardLayout, CodeCardMetrics, CodeCardRenderer, CodeCardRendererDependencies, TranscriptStyle } from "./code-card-contract.ts";
import { buildCodeCard } from "./code-cards.ts";
import { methodHook } from "./code-card-hook.ts";
import { createMouseCopy } from "./mouse-copy.ts";
import { cardCopyRows, copyInterval, proseCopyRows, tabbedSource, type CopyRow, type SelectionSnapshot } from "./selection-rows.ts";
import { frameUserMessage, USER_INSET } from "./user-card.ts";
import { isImageProtocolLine } from "./width.ts";

// This describes the private contract tested by probeMarkdown. Only render
// is wrapped on the prototype. Collect block/token output for one cold render
// on the observed instance, never on a streaming delta or by replaying a lexer.
type Token = {
	type: string; raw: string; text?: string; lang?: string; loose?: boolean;
	items?: { task?: boolean; tokens: Token[] }[];
};
type Lines = readonly string[];
type Block = { lines: Lines; width: number; nextTokenType?: string; highlightedCode: Map<string, Lines> };
type HostMarkdown = {
	text: string; paddingX: number; paddingY: number; theme: MarkdownTheme; defaultTextStyle?: DefaultTextStyle;
	options: MarkdownOptions; cachedText?: string; cachedWidth?: number; cachedLines?: string[];
	cachedTokens?: WeakRef<{ source: string; tokens: Token[] }>;
	blocks?: WeakRef<Map<string, Block>>;
	render(this: HostMarkdown, width: number): readonly string[];
	renderBlock(this: HostMarkdown, block: Block, token: Token, next: string | undefined, width: number, inner: number): void;
	renderToken(this: HostMarkdown, token: Token, ...args: unknown[]): string[];
	invalidate(): void;
};
type Surface = "assistant" | "user" | undefined;
type Capture = { token: Token; logical: string[]; tasks?: boolean[] };
type Recordings = {
	fresh: { token: Token; next?: string; lines: Lines }[];
	reused: Map<string, Lines>;
};

function completeFence(raw: string): boolean {
	const opening = /^ {0,3}(`{3,}|~{3,})[^\n]*\n/.exec(raw);
	if (!opening) return false;
	const marker = opening[1];
	if (marker[0] === "`" && opening[0].slice(opening[0].indexOf(marker) + marker.length).includes("`")) return false;
	const end = raw.endsWith("\n") ? raw.length - 1 : raw.length;
	const start = raw.lastIndexOf("\n", end - 1) + 1;
	if (start < opening[0].length) return false;
	const closing = /^ {0,3}(`+|~+)[ \t]*$/.exec(raw.slice(start, end));
	return !!closing && closing[1][0] === marker[0] && closing[1].length >= marker.length;
}

function captureFor(token: Token): Capture | undefined {
	if (["paragraph", "heading", "space", "text"].includes(token.type)) return { token, logical: [] };
	if (token.type !== "list" || token.loose || !token.items?.length) return;
	const tasks: boolean[] = [];
	for (const item of token.items) {
		const tokens = item.tokens;
		const offset = item.task && tokens?.[0]?.type === "checkbox" ? 1 : 0;
		if (tokens?.length !== offset + 1 || !["text", "paragraph"].includes(tokens[offset].type)) return;
		tasks.push(!!item.task);
	}
	return { token, logical: [], tasks };
}

function drawCard(md: HostMarkdown, block: Block, token: Token, width: number, inner: number, metrics: CodeCardMetrics, style: TranscriptStyle) {
	if (token.type !== "code" || typeof token.text !== "string" || typeof token.raw !== "string" || !completeFence(token.raw) ||
		md.defaultTextStyle != null || !(block.highlightedCode instanceof Map) || inner !== width - 2 * md.paddingX) return;
	return buildCodeCard({
		body: token.text, language: token.lang, width, paddingX: md.paddingX, metrics, ...style,
		highlight(body, language) {
			if (!md.theme.highlightCode) return body.split("\n").map(line => md.theme.codeBlock(line));
			const key = `${language ?? ""}\0${body}`;
			const cached = block.highlightedCode.get(key);
			if (cached) return cached;
			const lines = md.theme.highlightCode(body, language);
			if (Array.isArray(lines)) block.highlightedCode.set(key, lines);
			return lines;
		},
	});
}

export function createCodeCardRenderer(deps: CodeCardRendererDependencies): CodeCardRenderer {
	let enabled = false;
	let disposed = false;
	let observing: { surface?: Surface } | undefined;
	let surfaces = new WeakMap<HostMarkdown, Surface>();
	// Key by the immutable rendered rows, not Pi's mutable block. Do not
	// attach metadata to a host object or retain a token tree.
	let layouts = new WeakMap<Lines, CodeCardLayout | CopyRow[]>();
	const active = () => { try { return enabled && deps.isActive(); } catch { return false; } };
	// A user frame and its copy map belong to the same native render. Never
	// mutate Pi's output array or use equal-looking text as a cache key.
	let snapshots = new WeakMap<object, { native: Lines; view: SelectionSnapshot }>();
	const copy = createMouseCopy(deps.metrics, () => active() ? deps.currentTui?.() : undefined, node => snapshots.get(node));
	const hook = methodHook<HostMarkdown, [number], readonly string[]>();

	// Only keep the row map after the render job, not the weak token/block
	// caches or a duplicate copy of the message returned by other transformers.
	function mapRows(md: HostMarkdown, lines: Lines, source: string, records: Recordings): CopyRow[] | undefined {
		if (lines !== md.cachedLines || md.cachedWidth === undefined) return;
		const parsed = md.cachedTokens?.deref();
		if (!parsed || parsed.source !== source.replace(/\t/g, "   ")) return;
		const blocks = md.blocks?.deref();
		const rows: CopyRow[] = new Array(md.paddingY);
		const recover = tabbedSource(source, parsed.tokens);
		let cursor = 0;
		for (const [index, token] of parsed.tokens.entries()) {
			const next = parsed.tokens[index + 1]?.type;
			const fresh = records.fresh[cursor];
			const painted = fresh?.token === token && fresh.next === next ? records.fresh[cursor++].lines
				: records.reused.get(token.raw) ?? blocks?.get(token.raw)?.lines;
			if (!painted || !painted.every((s, i) => lines[rows.length + i] === s)) return;
			records.reused.set(token.raw, painted);
			const layout = layouts.get(painted);
			// Advance over all tokens. A trailing spacer has no mapping and is
			// copied as an ordinary blank row, like any other host spacer.
			const body = recover?.(index, Array.isArray(layout) ? undefined : layout);
			const mapped = !layout || Array.isArray(layout) ? layout : cardCopyRows(layout, body ?? layout.body);
			for (let i = 0; i < painted.length; i++) rows.push(mapped?.[i]);
		}
		if (cursor !== records.fresh.length || rows.length + md.paddingY !== lines.length) return;
		rows.length = lines.length; // include matching bottom padding, just like the top
		return rows;
	}

	function render(md: HostMarkdown, width: number, native: HostMarkdown["render"], style: TranscriptStyle) {
		const options = md.options;
		const transform = options?.transform;
		if (typeof transform !== "function") return native.call(md, width);
		if (md.cachedLines && md.cachedText === md.text && md.cachedWidth === width) {
			const lines = native.call(md, width);
			const saved = md.paddingY === 1 ? snapshots.get(md) : undefined;
			return saved?.native === lines ? saved.view.lines : lines;
		}
		if (!Object.isExtensible(md) || Object.hasOwn(md, "renderBlock") || Object.hasOwn(md, "renderToken")) return native.call(md, width);
		// Pi supplies this pair of options and a blank row on each side only
		// for user messages. Reserve rail space for width-sensitive transformers;
		// only the actual user observer can authorize changing a block.
		const reserve = md.paddingY === 1 && typeof md.defaultTextStyle?.bgColor === "function" &&
			options.preserveOrderedListMarkers && options.preserveBackslashEscapes &&
			width - 2 * (md.paddingX + USER_INSET) >= 8 ? 2 * USER_INSET : 0;
		let userColumns = 0;
		const nativeBlock = md.renderBlock, nativeToken = md.renderToken;
		let capture: Capture | undefined;
		let records: Recordings | undefined;
		let source = "";
		const observation: { surface?: Surface } = {};
		const tokenHook: HostMarkdown["renderToken"] = function (token, ...args) {
			const logical = nativeToken.call(this, token, ...args);
			if (capture?.token === token) {
				if (!capture.tasks) capture.logical = logical;
			} else if (capture?.tasks && logical.length === 1 && token.type !== "checkbox") capture.logical.push(logical[0]);
			return logical;
		};
		const blockHook: HostMarkdown["renderBlock"] = function (block, token, next, w, inner) {
			if (!records) return nativeBlock.call(this, block, token, next, w, inner);
			// A repeated raw block may already have painted its first occurrence
			// from Pi's previous cache. Save it before a new successor changes it.
			if (block.width === w && !records.reused.has(token.raw)) records.reused.set(token.raw, block.lines);
			const card = observation.surface === "assistant" && drawCard(this, block, token, w, inner, deps.metrics, style);
			if (card) {
				block.lines = next && next !== "space" ? [...card.lines, " ".repeat(w)] : card.lines;
				block.width = w;
				block.nextTokenType = next;
				layouts.set(block.lines, card.layout);
			} else {
				const current = captureFor(token);
				capture = current;
				try {
					nativeBlock.call(this, block, token, next, w - userColumns, inner - userColumns);
					if (userColumns) block.width = w; // Pi keys reuse by the outer render width.
				} finally { capture = undefined; }
				if (current?.logical.length) {
					try {
						const rows = proseCopyRows(current.logical, block.lines, this.paddingX, deps.metrics, current.tasks);
						if (rows) layouts.set(block.lines, rows);
					} catch { /* selection is optional */ }
				}
			}
			records.fresh.push({ token, next, lines: block.lines });
		};
		// The observer may be anywhere in Pi's chain. Intercept the chain's
		// return value once, so later transformers and Mermaid are honored too.
		const scoped: MarkdownOptions = {
			...options,
			transform(text, available) {
				const outer = observing;
				observing = observation;
				const columns = reserve && !isImageProtocolLine(text) ? reserve : 0;
				try { source = transform.call(options, text, available - columns); }
				finally { observing = outer; }
				const surface = observation.surface;
				// Image protocols are positioned by the host. A transformer can
				// introduce one even when the original prompt contained only text.
				if (surface === "user" && columns && (source === text || !isImageProtocolLine(source))) userColumns = columns;
				const framed = surface === "user" && !userColumns ? undefined : surface;
				// Rebuild unchanged layouts only when eligibility changes (stream
				// to final or vice versa), never for ordinary message deltas.
				if (surfaces.get(md) !== framed) {
					const blocks = md.blocks?.deref();
					if (blocks instanceof Map) for (const block of blocks.values()) block.width = -1;
					surfaces.set(md, framed);
				}
				if (surface) {
					records = { fresh: [], reused: new Map() };
					md.renderBlock = blockHook;
					md.renderToken = tokenHook;
				}
				return source;
			},
		};
		try {
			if (!Reflect.set(md, "options", scoped)) return native.call(md, width);
			const lines = native.call(md, width);
			if (records && md.cachedWidth === width && md.cachedText === md.text) {
				try {
					const rows = mapRows(md, lines, source, records);
					if (rows) {
						const card = userColumns ? frameUserMessage(lines, rows, width, md.paddingX, style, deps.metrics) : undefined;
						const view = card ?? { width, lines, rows };
						snapshots.set(md, { native: lines, view });
						return view.lines;
					}
				} catch { /* preserve native selection on unknown layouts */ }
			}
			return lines;
		} finally {
			if (md.options === scoped) md.options = options;
			if (md.renderToken === tokenHook) Reflect.deleteProperty(md, "renderToken");
			if (md.renderBlock === blockHook) Reflect.deleteProperty(md, "renderBlock");
		}
	}

	const observe: CodeCardRenderer["observe"] = (text, context) => {
		if (observing && context?.isStreaming === false && (context.messageType === "assistant" || context.messageType === "user")) {
			observing.surface = context.messageType;
		}
		return text;
	};

	// Check the actual transformer, cache, wrapping and row-map behavior before
	// installing either hook. This throwaway component has no terminal, session
	// or global theme. No version string predicts that contract.
	function probeMarkdown(ctor: typeof Markdown): boolean {
		const plain = (s: string) => s;
		let transforms = 0, highlights = 0;
		const theme: MarkdownTheme = {
			heading: plain, link: plain, linkUrl: plain, code: plain, codeBlock: plain, codeBlockBorder: plain,
			quote: plain, quoteBorder: plain, hr: plain, listBullet: plain, bold: plain, italic: plain,
			strikethrough: plain, underline: plain, highlightCode: body => { highlights++; return [body]; },
		};
		const sample = "ok\n\n```txt\na\tbcdefgh\n```";
		let streaming = true;
		const probe = new ctor(sample, 1, 0, theme, undefined, {
			transform: text => {
				transforms++;
				return observe(text, { messageType: "assistant", isStreaming: streaming });
			},
		});
		const md = probe as unknown as HostMarkdown;
		const style = { border: plain, label: plain, userBorder: plain };
		const first = render(md, 16, md.render, style);
		if (!first.some(line => line.includes("```txt"))) return false;
		streaming = false;
		probe.setText(sample);
		const lines = render(md, 16, md.render, style);
		const view = snapshots.get(md)?.view;
		const result = view && copyInterval(view.rows, 0, Infinity);
		if (!lines.some(line => line.includes("╭─ txt ")) || result !== "ok\n\na\tbcdefgh" ||
			!lines.every(line => deps.metrics.visibleWidth(line) === 16) || probe.render(16) !== lines ||
			transforms !== 2 || highlights !== 1) return false;
		probe.invalidate();
		return !md.cachedLines && !md.blocks;
	}

	function disable() {
		enabled = false;
		surfaces = new WeakMap();
		layouts = new WeakMap();
		snapshots = new WeakMap();
		copy.disable();
		hook.disable();
	}

	return {
		observe,
		enable(style) {
			if (disposed) return { ok: false, reason: "disposed" };
			if (enabled) return { ok: true };
			try {
				if (typeof deps.Markdown !== "function") return { ok: false, reason: "missing Markdown" };
				const proto = deps.Markdown.prototype as HostMarkdown;
				if (!proto || [proto.render, proto.renderBlock, proto.renderToken, proto.invalidate].some(fn => typeof fn !== "function")) return { ok: false, reason: "unsupported Markdown shape" };
				const { visibleWidth, sliceByColumn, stripAnsi } = deps.metrics;
				if ([visibleWidth, sliceByColumn, stripAnsi].some(fn => typeof fn !== "function")) return { ok: false, reason: "missing metrics" };
				const installed = hook.enable(proto, "render", () => probeMarkdown(deps.Markdown as typeof Markdown), native => function (width) {
					return active() ? render(this, width, native, style) : native.call(this, width);
				});
				// Standalone previews have no selection surface. Keep both hooks
				// inert until both checks succeed; roll back on either failure.
				if (!installed || ((deps.currentTui || deps.TuiAltScreen) && !copy.enable(deps.TuiAltScreen, deps.currentTui?.()))) {
					disable();
					return { ok: false, reason: installed ? "incompatible fullscreen selection" : "incompatible Markdown" };
				}
				enabled = true;
				return { ok: true };
			} catch {
				disable();
				return { ok: false, reason: "hook installation failed" };
			}
		},
		disable,
		dispose() { disable(); disposed = true; },
	};
}
