import { CODE_CARD_LAYOUT, type CodeCardLayout, type CodeCardRenderer, type CodeCardRendererDependencies } from "./code-card-contract.ts";
import { buildCodeCard } from "./code-cards.ts";
import { createMouseCopy } from "./mouse-copy.ts";
import { cardCopyRows, proseCopyRows, type CopyRow } from "./selection-rows.ts";

// Only a complete, top-level fenced token is eligible. The raw token must end
// at a matching closing fence, not just contain a later fence-like code line.
function completeFence(raw: string): boolean {
	const opening = /^ {0,3}(`{3,}|~{3,})[^\n]*\n/.exec(raw);
	if (!opening) return false;
	const marker = opening[1];
	if (marker[0] === "`" && opening[0].slice(opening[0].indexOf(marker) + marker.length).includes("`")) return false;
	const lines = raw.slice(opening[0].length).replace(/\n$/, "").split("\n");
	const closing = /^ {0,3}(`+|~+)[ \t]*$/.exec(lines[lines.length - 1] ?? "");
	return !!closing && closing[1][0] === marker[0] && closing[1].length >= marker.length;
}

// Only needed when literal tabs precede or occur inside a card. Stop tracking
// on any mismatch (e.g. a Markdown definition not present in the token list).
function advanceSource(source: string, start: number, raw: string): number {
	let i = start, at = 0;
	while (at < raw.length && i < source.length) {
		const ch = source[i++];
		const part = ch === "\t" ? "   " : ch;
		if (!raw.startsWith(part, at)) return -1;
		at += part.length;
	}
	return at === raw.length ? i : -1;
}

type Method = (this: any, ...args: any[]) => any;

export function createCodeCardRenderer(deps: CodeCardRendererDependencies): CodeCardRenderer {
	let enabled = false;
	let disposed = false;
	let generation = 0;
	const copy = createMouseCopy(deps.metrics, () => active() ? deps.currentTui?.() : undefined);
	let proto: { render: Method; renderBlock: Method; renderToken: Method } | undefined;
	let originalToken: Method | undefined;
	let tokenWrapper: Method | undefined;
	type Rendered = { lines: string[]; [CODE_CARD_LAYOUT]?: CodeCardLayout };
	let pending: Map<object, Map<string | undefined, Rendered>> | undefined;
	function record(token: object, next: string | undefined, rendered: Rendered) {
		if (!pending) return;
		const contexts = pending.get(token) ?? new Map();
		contexts.set(next, rendered);
		pending.set(token, contexts);
	}
	let prose = new WeakMap<object, CopyRow[]>();
	type Capture = { token: object; logical?: string[]; items?: string[] };
	let capturing: Capture | undefined;
	let originalRender: Method | undefined;
	let originalBlock: Method | undefined;
	let renderWrapper: Method | undefined;
	let blockWrapper: Method | undefined;
	let current: any;
	let observations = new WeakMap<object, { text: string; assistant: boolean; transcript: boolean }>();
	let previousObservations = new WeakMap<object, { text: string; source: string; messageType: string; isStreaming: boolean }>();
	const active = () => { try { return enabled && deps.isActive(); } catch { return false; } };
	const invalidate = () => { try { deps.invalidate(); } catch { /* cosmetic */ } };

	const disable = () => {
		const wasEnabled = enabled;
		enabled = false;
		generation++;
		observations = new WeakMap();
		previousObservations = new WeakMap();
		prose = new WeakMap();
		try { copy.disable(); } catch { /* foreign ownership */ }
		try { if (proto && proto.renderToken === tokenWrapper && originalToken) proto.renderToken = originalToken; } catch { /* foreign ownership */ }
		try { if (proto && proto.render === renderWrapper && originalRender) proto.render = originalRender; } catch { /* foreign ownership */ }
		try { if (proto && proto.renderBlock === blockWrapper && originalBlock) proto.renderBlock = originalBlock; } catch { /* foreign ownership */ }
		if (wasEnabled) invalidate();
	};

	// Read weak host caches only in the render job that created them. Keep
	// offsets and logical lines, never token trees, highlight maps or blocks.
	function remember(md: any, lines: string[]) {
		const observed = observations.get(md);
		if (!pending || !observed?.transcript || observed.text !== md.text || lines !== md.cachedLines) return;
		const parsed = md.cachedTokens?.deref();
		if (parsed?.source !== md.text.replace(/\t/g, "   ")) return;
		const blocks = md.blocks?.deref();
		const rows: CopyRow[] = new Array(md.paddingY);
		let sourceAt = md.text.includes("\t") ? 0 : -1;
		const reused = new Map<string, Rendered>();
		for (const [index, token] of parsed.tokens.entries()) {
			// Pi may reuse a token by identity, skip renderBlock entirely, or
			// overwrite a block when its next occurrence needs another spacer.
			const next = parsed.tokens[index + 1]?.type;
			const rendered = pending.get(token)?.get(next) ?? reused.get(token.raw) ?? blocks?.get(token.raw);
			const painted = rendered?.lines;
			if (!painted || !painted.every((s: string, i: number) => lines[rows.length + i] === s)) return;
			const rawStart = sourceAt;
			if (sourceAt >= 0) sourceAt = advanceSource(md.text, sourceAt, token.raw);
			reused.set(token.raw, rendered);
			const card = rendered[CODE_CARD_LAYOUT];
			let mapped = prose.get(painted);
			if (card) {
				const raw = sourceAt < 0 ? "" : md.text.slice(rawStart, sourceAt).replace(/\n$/, "");
				const body = raw.slice(raw.indexOf("\n") + 1, raw.lastIndexOf("\n"));
				mapped = cardCopyRows(card, body.replace(/\t/g, "   ") === card.body ? body : card.body);
				if (next && next !== "space") mapped.push({ line: { text: "", indent: 0 }, start: 0, end: 0, left: 0 });
			}
			for (let i = 0; i < painted.length; i++) rows.push(mapped?.[i]);
		}
		if (rows.length + md.paddingY === lines.length) copy.remember(md, { text: md.text, width: md.cachedWidth, lines, rows });
	}

	return {
		observe(text, context) {
			if (active() && current && typeof current === "object") {
				const instance = current;
				const assistant = context?.messageType === "assistant" && context.isStreaming === false;
				observations.set(instance, { text, assistant, transcript: assistant || context?.messageType === "user" });
				const previous = previousObservations.get(instance);
				const next = { text, source: instance.text, messageType: context?.messageType, isStreaming: context?.isStreaming };
				if (!previous || previous.text !== next.text || previous.source !== next.source ||
					previous.messageType !== next.messageType || previous.isStreaming !== next.isStreaming) {
					// Invalidate layouts, not the weak block map or its highlighting. The
					// host will rerender these same blocks once at their current width.
					try {
						const blocks = instance.blocks?.deref();
						if (blocks instanceof Map) for (const block of blocks.values()) {
							if (block && typeof block === "object") block.width = -1;
						}
					} catch { /* a foreign cache shape must not change the observed text */ }
				}
				previousObservations.set(instance, next);
			}
			return text;
		},
		enable() {
			if (disposed) return { ok: false, reason: "disposed" };
			if (enabled) return { ok: true };
			try {
				if (deps.version !== "1.10.0") return { ok: false, reason: "unsupported version" };
				if (typeof deps.Markdown !== "function") return { ok: false, reason: "missing Markdown" };
				if (!deps.metrics || [deps.metrics.visibleWidth, deps.metrics.sliceByColumn, deps.metrics.truncateToWidth, deps.metrics.stripAnsi].some(fn => typeof fn !== "function")) return { ok: false, reason: "missing metrics" };
				const p = (deps.Markdown as { prototype?: any }).prototype;
				if (!p || typeof p.render !== "function" || typeof p.renderBlock !== "function" || typeof p.renderToken !== "function" || typeof p.invalidate !== "function") return { ok: false, reason: "unsupported Markdown shape" };
				proto = p;
				const nativeRender: Method = p.render;
				const nativeBlock: Method = p.renderBlock;
				originalRender = nativeRender;
				originalBlock = nativeBlock;
				const ownGeneration = ++generation;
				const nativeToken: Method = p.renderToken;
				originalToken = nativeToken;
				tokenWrapper = function (this: any, ...args: any[]) {
					const logical = nativeToken.apply(this, args);
					if (generation === ownGeneration && capturing && current === this) {
						if (args[0] === capturing.token) capturing.logical = logical;
						else if (capturing.items && logical.length === 1) capturing.items.push(logical[0]);
					}
					return logical;
				};
				renderWrapper = function (this: any, ...args: any[]) {
					if (generation !== ownGeneration || !active()) return nativeRender.apply(this, args);
					if (this.cachedLines && this.cachedText === this.text && this.cachedWidth === args[0]) return nativeRender.apply(this, args);
					const previous = current, outer = pending;
					current = this;
					pending = new Map();
					observations.delete(this);
					try {
						const lines = nativeRender.apply(this, args);
						try { remember(this, lines); } catch { /* selection is optional */ }
						return lines;
					} finally { current = previous; pending = outer; }
				};
				blockWrapper = function (this: any, block: any, token: any, next: any, width: any, contentWidth: any) {
					if (generation !== ownGeneration || !active()) return nativeBlock.call(this, block, token, next, width, contentWidth);
					let delegated = false;
					let nativeCallbackFailed = false;
					const stock = () => {
						if (block && typeof block === "object") delete block[CODE_CARD_LAYOUT];
						delegated = true;
						if (!pending || current !== this || !observations.get(this)?.transcript) return nativeBlock.call(this, block, token, next, width, contentWidth);
						const outer = capturing;
						const simpleList = token.type === "list" && !token.loose && token.items.every((item: any) =>
							item.tokens?.length === 1 && ["text", "paragraph"].includes(item.tokens[0].type));
						const capture: Capture = { token, items: simpleList ? [] : undefined };
						capturing = capture;
						try {
							const result = nativeBlock.call(this, block, token, next, width, contentWidth);
							record(token, next, { lines: block.lines });
							const logical = capture.items ?? capture.logical;
							if (logical && (simpleList || ["paragraph", "heading", "space", "text"].includes(token.type))) {
								try {
									const rows = proseCopyRows(logical, block.lines, this.paddingX, deps.metrics, simpleList);
									if (rows) prose.set(block.lines, rows);
								} catch { /* a mapping failure must not change native rendering */ }
							}
							return result;
						} finally { capturing = outer; }
					};
					try {
						const observed = observations.get(this);
						const cached = this.cachedTokens?.deref();
						if (token?.type !== "code" || current !== this || !observed?.assistant || observed.text !== this.text ||
							cached?.source !== this.text.replace(/\t/g, "   ") || !Array.isArray(cached.tokens) || !cached.tokens.includes(token) ||
							!block || !(block.highlightedCode instanceof Map) ||
							typeof token.raw !== "string" || typeof token.text !== "string" ||
							(token.lang !== undefined && typeof token.lang !== "string") || !completeFence(token.raw) ||
							this.defaultTextStyle != null || !this.theme || typeof this.theme.codeBlockBorder !== "function" ||
							!Number.isSafeInteger(width) || !Number.isSafeInteger(this.paddingX) || contentWidth !== Math.max(1, width - 2 * this.paddingX)) return stock();
						let highlighted: readonly string[];
						if (typeof this.theme.highlightCode === "function") {
							const key = `${token.lang ?? ""}\0${token.text}`;
							highlighted = block.highlightedCode.get(key);
							if (!highlighted) {
								try { highlighted = this.theme.highlightCode(token.text, token.lang); }
								catch (error) { nativeCallbackFailed = true; throw error; }
								if (!Array.isArray(highlighted)) return stock();
								block.highlightedCode.set(key, highlighted);
							}
						} else {
							if (typeof this.theme.codeBlock !== "function") return stock();
							try { highlighted = token.text.split("\n").map((line: string) => this.theme.codeBlock(line)); }
							catch (error) { nativeCallbackFailed = true; throw error; }
						}
						const card = buildCodeCard({ body: token.text, highlighted, language: token.lang, width, paddingX: this.paddingX, border: (text) => this.theme.codeBlockBorder(text), metrics: deps.metrics });
						if (!card) return stock();
						block.lines = next && next !== "space" ? [...card.lines, " ".repeat(width)] : card.lines;
						block.width = width;
						block.nextTokenType = next;
						block[CODE_CARD_LAYOUT] = card.layout;
						record(token, next, { lines: block.lines, [CODE_CARD_LAYOUT]: card.layout });
						return;
					} catch (error) {
						// These are the native callbacks themselves, not layout failures:
						// propagate once instead of invoking them a second time via fallback.
						if (delegated || nativeCallbackFailed) throw error;
						return stock();
					}
				};
				p.render = renderWrapper;
				p.renderBlock = blockWrapper;
				p.renderToken = tokenWrapper;
				copy.enable(deps.TuiAltScreen);
				enabled = true;
				invalidate();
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
