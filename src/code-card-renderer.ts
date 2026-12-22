import type { DefaultTextStyle, Markdown, MarkdownOptions, MarkdownTheme } from "@earendil-works/pi-tui";
import type { CodeCardLayout, CodeCardMetrics, CodeCardRenderer, CodeCardRendererDependencies, TranscriptStyle } from "./code-card-contract.ts";
import { buildCodeCard } from "./code-cards.ts";
import { methodHook } from "./code-card-hook.ts";
import { createMouseCopy } from "./mouse-copy.ts";
import { cardCopyRows, copyInterval, proseCopyRows, RAIL_END, tabbedSource, type CopyRow, type SelectionSnapshot } from "./selection-rows.ts";
import { frameUserMessage, USER_INSET } from "./user-card.ts";
import { isImageProtocolLine } from "./width.ts";

// The private contract tested by probeMarkdown. Only render is wrapped on the
// prototype; renderBlock is shadowed on one instance, for one cold render.
type Token = { type: string; raw: string; text?: string; lang?: string; tokens?: Token[]; items?: Token[] };
type Lines = readonly string[];
type Block = { lines: Lines; width: number; nextTokenType?: string; highlightedCode: Map<string, Lines> };
type HostMarkdown = {
	text: string; paddingX: number; paddingY: number; theme: MarkdownTheme; defaultTextStyle?: DefaultTextStyle;
	options: MarkdownOptions; cachedText?: string; cachedWidth?: number; cachedLines?: Lines;
	blocks?: WeakRef<Map<string, Block>>;
	render(this: HostMarkdown, width: number): Lines;
	renderBlock(this: HostMarkdown, block: Block, token: Token, next: string | undefined, width: number, inner: number): void;
	renderToken(this: HostMarkdown, token: Token, width: number, next?: string): string[];
	invalidate(): void;
};
type Host = { native: HostMarkdown["render"]; style: TranscriptStyle };
/** What an off-screen render leaves for the copy map: every block, in order. */
type Trace = { source: string; inset: number; blocks: { token: Token; lines: Lines; layout?: CodeCardLayout; logical: Lines }[] };
/** No block wraps at this width, and Pi pads only in renderBlock and in tables. */
const UNWRAPPED = 1e9;
/** Tables pad every cell to the widest one, so they are never laid out unwrapped. */
const hasTable = (token: Token): boolean => token.type === "table" ||
	[token.tokens, token.items].some(children => Array.isArray(children) && children.some(hasTable));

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
	const { metrics } = deps;
	let host: Host | undefined;
	let disposed = false;
	let observing: { surface?: "assistant" | "user"; final?: boolean } | undefined;
	/** Components whose cached fences are cards, not Pi's own. */
	let carded = new WeakSet<HostMarkdown>();
	/** What a transformer made of a painted text, kept only when it changed it. */
	let sources = new WeakMap<HostMarkdown, string>();
	const active = () => { try { return !!host && deps.isActive(); } catch { return false; } };
	const copy = createMouseCopy(metrics, () => active() ? deps.currentTui?.() : undefined, node => host && copyMap(node, host));
	const hook = methodHook<HostMarkdown, [number], Lines>();

	/** Paint only: a warm frame is Pi's own cache, and nothing is kept for a copy that may never come. */
	function render(md: HostMarkdown, width: number, { native, style }: Host, trace?: Trace): Lines {
		const options = md.options;
		const transform = options?.transform;
		if ((typeof transform !== "function" && !trace) || (md.cachedLines && md.cachedText === md.text && md.cachedWidth === width) ||
			!Object.isExtensible(md) || Object.hasOwn(md, "renderBlock")) return native.call(md, width);
		// Pi supplies this pair of options and a blank row on each side only
		// for user messages. Reserve rail space for width-sensitive transformers;
		// only the actual user observer can authorize changing a block.
		const reserve = md.paddingY === 1 && typeof md.defaultTextStyle?.bgColor === "function" &&
			options.preserveOrderedListMarkers && options.preserveBackslashEscapes &&
			width - 2 * (md.paddingX + USER_INSET) >= 8 ? 2 * USER_INSET : 0;
		const nativeBlock = md.renderBlock;
		const observation: NonNullable<typeof observing> = {};
		let cards = false;
		let columns = 0;
		const blockHook: HostMarkdown["renderBlock"] = function (block, token, next, w, inner) {
			const card = cards ? drawCard(this, block, token, w, inner, metrics, style) : undefined;
			if (card) {
				block.lines = next && next !== "space" ? [...card.lines, " ".repeat(w)] : card.lines;
				block.nextTokenType = next;
			} else nativeBlock.call(this, block, token, next, w - columns, inner - columns);
			// Pi keys reuse by the outer width. A trace must see every block, repeats too.
			block.width = trace ? -1 : w;
			trace?.blocks.push({ token, lines: block.lines, layout: card?.layout, logical: card || hasTable(token) ? [] : this.renderToken(token, UNWRAPPED, next) });
		};
		// The observer may be anywhere in Pi's chain. Intercept the chain's
		// return value once, so later transformers and Mermaid are honored too.
		const scoped: MarkdownOptions = {
			...options,
			transform(text, available) {
				const outer = observing;
				observing = observation;
				const rails = isImageProtocolLine(text) ? 0 : reserve;
				let source: string;
				try { source = transform ? transform.call(options, text, available - rails) : text; }
				finally { observing = outer; }
				// Image protocols are positioned by the host. A transformer can
				// introduce one even when the original prompt contained only text.
				if (observation.surface === "user" && (source === text || !isImageProtocolLine(source))) columns = rails;
				cards = observation.surface === "assistant" && observation.final === true;
				// The final update changes how complete fences look, not their source
				// or width, so Pi would reuse them. Its other blocks stay as they are.
				if (cards !== carded.has(md)) {
					const blocks = md.blocks?.deref();
					if (blocks instanceof Map) for (const [raw, block] of blocks) if (completeFence(raw)) block.width = -1;
					if (cards) carded.add(md); else carded.delete(md);
				}
				if (trace) trace.source = source;
				else if (source === text) sources.delete(md);
				else sources.set(md, source);
				if (cards || columns || trace) md.renderBlock = blockHook;
				return source;
			},
		};
		try {
			if (!Reflect.set(md, "options", scoped)) return native.call(md, width);
			const lines = native.call(md, width);
			const framed = columns && lines === md.cachedLines ? frameUserMessage(lines, width, md.paddingX, style, metrics) : undefined;
			if (!framed) return lines;
			if (trace) trace.inset = USER_INSET;
			// Pi's own cache serves the frame from here on; its array is not edited.
			return md.cachedLines = framed;
		} finally {
			if (md.options === scoped) md.options = options;
			if (md.renderBlock === blockHook) Reflect.deleteProperty(md, "renderBlock");
		}
	}

	/** Lay a selected message out once more, off screen, and align each block with
	 * its own unwrapped text. Pi runs transformers again on every resize, so one
	 * more pass is part of their contract. A different result means no map, even
	 * when it paints the same rows: those rows may hide a tab or a line break. */
	function copyMap(node: object, host: Host): SelectionSnapshot | undefined {
		const ctor = deps.Markdown as typeof Markdown;
		if (!(node instanceof ctor)) return;
		const md = node as unknown as HostMarkdown;
		const { cachedLines: lines, cachedWidth: width, paddingX, paddingY } = md;
		if (!lines || width === undefined || md.cachedText !== md.text) return;
		// Same theme, colors included: they count toward a card's size budget.
		// Only the quote border is marked, to tell it from a rail in the text.
		const theme: MarkdownTheme = Object.create(md.theme, { quoteBorder: { value: (rail: string) => md.theme.quoteBorder(rail) + RAIL_END } });
		const twin = new ctor(md.text, paddingX, paddingY, theme, md.defaultTextStyle, md.options) as unknown as HostMarkdown;
		const trace: Trace = { source: "", inset: 0, blocks: [] };
		const again = render(twin, width, host, trace);
		if (trace.source !== (sources.get(md) ?? md.text) || again.length !== lines.length || again.some((line, i) => line !== lines[i] && metrics.stripAnsi(line) !== metrics.stripAnsi(lines[i]))) return;
		const { inset, blocks } = trace;
		const edge: CopyRow[] = Array(paddingY).fill(inset ? "frame" : undefined);
		const rows = [...edge];
		const recover = tabbedSource(trace.source, blocks.map(block => block.token));
		for (const [index, { lines: painted, layout, logical }] of blocks.entries()) {
			// Advance over all tokens, not just the cards.
			const body = recover?.(index, layout);
			const mapped = layout ? cardCopyRows(layout, body ?? layout.body) : proseCopyRows(logical, painted, paddingX, metrics);
			for (const [i, line] of painted.entries()) {
				const row = mapped?.[i];
				if (row === "frame") { rows.push(row); continue; }
				// Tables and anything else laid out for this width copy as displayed.
				const text = row ? "" : metrics.stripAnsi(line).slice(paddingX).trimEnd();
				rows.push(row ? { ...row, left: row.left + inset } : { line: { text, indent: 0 }, start: 0, end: text.length, left: paddingX + inset });
			}
		}
		rows.push(...edge);
		return rows.length === lines.length ? { width, lines, rows } : undefined;
	}

	const observe: CodeCardRenderer["observe"] = (text, context) => {
		if (observing && (context?.messageType === "assistant" || context?.messageType === "user")) {
			observing.surface = context.messageType;
			observing.final = context.isStreaming === false;
		}
		return text;
	};

	// Check the actual transformer, cache, wrapping and copy behavior before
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
		const sample = "- ok then, wrap\n\n```txt\na\tbcdefgh\n```";
		let streaming = true;
		const probe = new ctor(sample, 1, 0, theme, undefined, {
			transform: text => {
				transforms++;
				return observe(text, { messageType: "assistant", isStreaming: streaming });
			},
		});
		const md = probe as unknown as HostMarkdown;
		const host: Host = { native: md.render, style: { border: plain, label: plain, userBorder: plain } };
		if (!render(md, 16, host).some(line => line.includes("```txt"))) return false;
		streaming = false;
		probe.setText(sample);
		const lines = render(md, 16, host);
		if (!lines.some(line => line.includes("╭─ txt ")) || !lines.every(line => metrics.visibleWidth(line) === 16) ||
			probe.render(16) !== lines || md.cachedLines !== lines || transforms !== 2 || highlights !== 1) return false;
		const map = copyMap(md, host);
		if (!map || copyInterval(map.rows, 0, Infinity) !== "- ok then, wrap\n\na\tbcdefgh") return false;
		probe.invalidate();
		return !md.cachedLines && !md.blocks;
	}

	function disable() {
		host = undefined;
		carded = new WeakSet();
		sources = new WeakMap();
		copy.disable();
		hook.disable();
	}

	return {
		observe,
		enable(style) {
			if (disposed) return { ok: false, reason: "disposed" };
			if (host) return { ok: true };
			try {
				if (typeof deps.Markdown !== "function") return { ok: false, reason: "missing Markdown" };
				const proto = deps.Markdown.prototype as HostMarkdown;
				if (!proto || [proto.render, proto.renderBlock, proto.renderToken, proto.invalidate].some(fn => typeof fn !== "function")) return { ok: false, reason: "unsupported Markdown shape" };
				if ([metrics.visibleWidth, metrics.sliceByColumn, metrics.stripAnsi].some(fn => typeof fn !== "function")) return { ok: false, reason: "missing metrics" };
				let ready: Host | undefined;
				const installed = hook.enable(proto, "render", () => probeMarkdown(deps.Markdown as typeof Markdown), native => {
					const own = ready = { native, style };
					return function (width) { return active() ? render(this, width, own) : native.call(this, width); };
				});
				// Standalone previews have no selection surface. Keep both hooks
				// inert until both checks succeed; roll back on either failure.
				if (!installed || ((deps.currentTui || deps.TuiAltScreen) && !copy.enable(deps.TuiAltScreen, deps.currentTui?.()))) {
					disable();
					return { ok: false, reason: installed ? "incompatible fullscreen selection" : "incompatible Markdown" };
				}
				host = ready;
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
