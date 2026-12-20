import assert from "node:assert/strict";
import { test } from "node:test";
import { Markdown, sliceByColumn, TuiAltScreen, visibleWidth, type MarkdownTheme } from "@earendil-works/pi-tui";
import { AssistantMessageComponent } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/assistant-message.js";
import { createCodeCardRenderer } from "../src/code-card-renderer.ts";
import { stripAnsi } from "../src/width.ts";

const identity = (s: string) => s;
const metrics = { sliceByColumn, visibleWidth, stripAnsi };
const style = { border: identity, label: identity };
const source = "```python\nif ready:\n\tprint('yes')\n```";
const normalized = "```python\nif ready:\n   print('yes')\n```";
const message = (text: string): NonNullable<ConstructorParameters<typeof AssistantMessageComponent>[0]> => ({
	role: "assistant", content: [{ type: "text", text }], api: "openai-responses", provider: "test", model: "synthetic",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "stop", timestamp: 0,
});
function theme(highlightCode?: MarkdownTheme["highlightCode"]): MarkdownTheme {
	return { heading: identity, link: identity, linkUrl: identity, code: identity, codeBlock: identity, codeBlockBorder: identity, quote: identity, quoteBorder: identity, hr: identity, listBullet: identity, bold: identity, italic: identity, strikethrough: identity, underline: identity, highlightCode };
}
type Cache = {
	text: string;
	cachedLines: readonly string[];
	cachedTokens: WeakRef<{ source: string; tokens: Array<{ type: string; raw: string; text?: string }> }>;
	blocks: WeakRef<Map<string, { lines: readonly string[] }>>;
};
function markdownOf(component: AssistantMessageComponent): Cache {
	const slots = (component as unknown as { markdownSlots: Array<{ markdown: Markdown }> }).markdownSlots;
	assert.equal(slots.length, 1);
	assert.equal(slots[0].markdown.constructor, Markdown, "adapter must patch the constructor used by the real assistant");
	return slots[0].markdown as unknown as Cache;
}
function rows(component: AssistantMessageComponent) { return component.render(60).map(stripAnsi); }

test("real assistant transformer, cache provenance, highlighting and reversible warm lifecycle", () => {
	let active = true, highlights = 0, observations = 0;
	let component: AssistantMessageComponent;
	const adapter = createCodeCardRenderer({ Markdown, metrics, isActive: () => active });
	try {
		assert.equal(adapter.enable(style).ok, true);
		const transform = (text: string, context: { messageType: string; isStreaming: boolean }) => {
			observations++;
			assert.equal(context.messageType, "assistant");
			return adapter.observe(text, context);
		};
		component = new AssistantMessageComponent(message(source), false, theme((code) => { highlights++; return code.split("\n"); }), "", 1, [transform]);
		const md = markdownOf(component);
		const first = rows(component);
		assert.ok(observations > 0, "public observer invoked during actual Markdown render");
		assert.ok(first.some(line => /╭─ python /.test(line)), JSON.stringify(first));
		assert.ok(first.some(line => line.includes("│ if ready:")), JSON.stringify(first));
		assert.equal(md.text, source);
		const cache = md.cachedTokens.deref(), blocks = md.blocks.deref();
		assert.ok(cache && blocks);
		assert.equal(cache.source, normalized);
		const token = cache.tokens.find(t => t.type === "code"); assert.ok(token);
		assert.equal(token.text, "if ready:\n   print('yes')");
		const block = blocks.get(token.raw); assert.ok(block);
		assert.deepEqual(block.lines.map(stripAnsi), first.slice(1));
		assert.deepEqual(Object.getOwnPropertySymbols(block), [], "no adapter metadata on a native block");
		assert.equal(highlights, 1);
		const before = [...md.cachedLines];
		Object.freeze(md.cachedLines);
		assert.deepEqual(rows(component), first);
		assert.deepEqual(md.cachedLines, before);
		assert.equal(highlights, 1);
		active = false;
		adapter.disable();
		component.invalidate();
		const stock = rows(component);
		assert.ok(!stock.some(line => line.includes("╭─ python")));
		assert.notDeepEqual(stock, first);
		active = true;
		assert.equal(adapter.enable(style).ok, true);
		component.invalidate();
		assert.deepEqual(rows(component), first);
	} finally { adapter.dispose(); }
});

test("streaming stays native until complete; unsupported contexts remain stock", () => {
	let component: AssistantMessageComponent;
	const adapter = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		assert.equal(adapter.enable(style).ok, true);
		component = new AssistantMessageComponent(undefined, false, theme(), "", 1, [adapter.observe]);
		component.updateContent(message(source)!, true);
		const streaming = rows(component); assert.ok(!streaming.some(line => line.includes("╭─ python")));
		component.updateContent(message(source)!, false); component.invalidate();
		assert.ok(rows(component).some(line => line.includes("╭─ python")));
		for (const text of ["```python\nunfinished", "> ```python\n> x\n> ```", "    indented code"]) {
			const native = new AssistantMessageComponent(message(text), false, theme());
			const candidate = new AssistantMessageComponent(message(text), false, theme(), "", 1, [adapter.observe]);
			assert.deepEqual(rows(candidate), rows(native), text);
		}
	} finally { adapter.dispose(); }
});

test("compatible Markdown does not require a host version number", () => {
	const cards = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		assert.equal(cards.enable(style).ok, true);
		const component = new AssistantMessageComponent(message(source), false, theme(), "", 1, [cards.observe]);
		assert.ok(rows(component).some(line => line.includes("╭─ python ")));
	} finally { cards.dispose(); }
});

test("incompatible host behavior leaves both originals untouched, even when method names still match", () => {
	class ChangedMarkdown extends Markdown {
		override render(width: number) {
			const output = super.render(width);
			// Simulate a host that no longer preserves the rendered cache generation.
			this.invalidate();
			return output;
		}
	}
	class ChangedScreen {
		getActiveSelectionText() { return "stock"; }
		getSelectionBounds() { return undefined; }
		getSelectionColumns() { return { start: 0, end: 100 }; }
	}
	class BadBounds extends TuiAltScreen {}
	Object.defineProperty(BadBounds.prototype, "getSelectionBounds", { value: () => undefined });
	class WrongText extends TuiAltScreen {}
	Object.defineProperty(WrongText.prototype, "getActiveSelectionText", { value: () => "not selected", writable: true });
	class LockedScreen extends TuiAltScreen {}
	Object.defineProperty(LockedScreen.prototype, "getActiveSelectionText", {
		value: Reflect.get(TuiAltScreen.prototype, "getActiveSelectionText"), writable: false,
	});
	class LockedMarkdown extends Markdown {}
	Object.defineProperty(LockedMarkdown.prototype, "render", { value: Markdown.prototype.render, writable: false });
	const native = new AssistantMessageComponent(message(source), false, theme());
	const expected = rows(native);
	for (const [ctor, screen] of [
		[class {}, TuiAltScreen], [ChangedMarkdown, TuiAltScreen], [LockedMarkdown, TuiAltScreen],
		[Markdown, undefined], [Markdown, class {}], [Markdown, ChangedScreen], [Markdown, LockedScreen],
		[Markdown, WrongText], [Markdown, BadBounds],
	] as const) {
		const previous = Reflect.get(ctor.prototype, "render");
		const originalCopy = screen && Reflect.get(screen.prototype, "getActiveSelectionText");
		const adapter = createCodeCardRenderer({
			Markdown: ctor, TuiAltScreen: screen, currentTui: () => screen && Object.create(screen.prototype),
			metrics, isActive: () => true,
		});
		try {
			assert.equal(adapter.enable(style).ok, false, `${ctor.name} / ${screen?.name}`);
			assert.equal(Reflect.get(ctor.prototype, "render"), previous);
			if (screen) assert.equal(Reflect.get(screen.prototype, "getActiveSelectionText"), originalCopy);
			const candidate = new AssistantMessageComponent(message(source), false, theme(), "", 1, [adapter.observe]);
			assert.deepEqual(rows(candidate), expected);
		} finally { adapter.dispose(); }
	}
});

test("fullscreen needs the actual selection hook, not just another compatible constructor", () => {
	const original = Markdown.prototype.render;
	const screen = TuiAltScreen.prototype;
	const copy = Reflect.get(screen, "getActiveSelectionText");
	const shadowed = Object.create(screen, {
		mode: { value: "fullscreen" }, getActiveSelectionText: { value: () => "not hooked" },
	});
	for (const current of [shadowed, { mode: "fullscreen" }]) {
		const adapter = createCodeCardRenderer({ Markdown, TuiAltScreen, currentTui: () => current, metrics, isActive: () => true });
		try {
			assert.equal(adapter.enable(style).ok, false);
			assert.equal(Markdown.prototype.render, original);
			assert.equal(Reflect.get(screen, "getActiveSelectionText"), copy);
		} finally { adapter.dispose(); }
	}
});

test("a broken column slicer cannot pass preflight just because it is callable", () => {
	const original = Markdown.prototype.render;
	const adapter = createCodeCardRenderer({
		Markdown, metrics: { ...metrics, sliceByColumn: s => s }, isActive: () => true,
	});
	try {
		assert.equal(adapter.enable(style).ok, false);
		assert.equal(Markdown.prototype.render, original);
	} finally { adapter.dispose(); }
});

test("re-enable refuses a replacement that no longer forwards to the selection adapter", () => {
	const screen = TuiAltScreen.prototype as unknown as { getActiveSelectionText(): string | undefined };
	const original = screen.getActiveSelectionText;
	const render = Markdown.prototype.render;
	const adapter = createCodeCardRenderer({ Markdown, TuiAltScreen, metrics, isActive: () => true });
	try {
		assert.ok(adapter.enable(style).ok);
		const replacement = function (this: TuiAltScreen) { return original.call(this); };
		screen.getActiveSelectionText = replacement;
		adapter.disable();
		assert.equal(adapter.enable(style).ok, false);
		assert.equal(screen.getActiveSelectionText, replacement);
		assert.equal(Markdown.prototype.render, render);
	} finally {
		adapter.dispose();
		screen.getActiveSelectionText = original;
	}
});

test("missing transformer and unknown background style preserve stock, native errors propagate", () => {
	const adapter = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		assert.equal(adapter.enable(style).ok, true);
		const noTransform = new Markdown(source, 1, 0, theme());
		const baseline = noTransform.render(60).map(stripAnsi);
		assert.ok(!baseline.some(line => line.includes("╭─ python")));
		const background = new Markdown(source, 1, 0, theme(), { bgColor: s => `\x1b[45m${s}\x1b[49m` }, { transform: (text) => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
		const nativeBg = new Markdown(source, 1, 0, theme(), { bgColor: s => `\x1b[45m${s}\x1b[49m` });
		assert.deepEqual(background.render(60), nativeBg.render(60));
		const failure = new Error("native highlighter failure");
		let highlightFailures = 0;
		const broken = new Markdown(source, 1, 0, theme(() => { highlightFailures++; throw failure; }), undefined, { transform: text => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
		assert.throws(() => broken.render(60), error => error === failure);
		assert.equal(highlightFailures, 1, "native callback errors must not be retried through fallback");
		assert.ok(!Object.hasOwn(broken, "renderBlock") && !Object.hasOwn(broken, "renderToken"));
		let styleFailures = 0;
		const brokenTheme = theme();
		brokenTheme.codeBlock = () => { styleFailures++; throw failure; };
		const brokenStyle = new Markdown(source, 1, 0, brokenTheme, undefined, { transform: text => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
		assert.throws(() => brokenStyle.render(60), error => error === failure);
		assert.equal(styleFailures, 1);
	} finally { adapter.dispose(); }
});

test("stream deltas reuse completed paragraphs, then finalize unchanged fences without a full invalidate", () => {
	const mdTheme = theme(code => code.split("\n"));
	let boldCalls = 0;
	mdTheme.bold = text => { boldCalls++; return text; };
	const cards = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		assert.equal(cards.enable(style).ok, true);
		const component = new AssistantMessageComponent(undefined, false, mdTheme, "", 1, [cards.observe]);
		const prefix = Array.from({ length: 60 }, (_, i) => "**steady " + i + "**").join("\n\n") + "\n\n" + source + "\n\n";
		const update = (tail: string, streaming: boolean) => {
			component.updateContent(message(prefix + tail)!, streaming);
			return rows(component).some(line => line.includes("╭─ python"));
		};
		assert.equal(update("word", true), false);
		const before = boldCalls;
		assert.ok(before >= 60);
		for (let i = 0; i < 10; i++) assert.equal(update("word" + i, true), false);
		assert.equal(boldCalls, before, "no re-styling of unchanged blocks on each delta");
		assert.equal(update("word9", false), true, "same text, now eligible");
		assert.equal(update("word9", true), false, "never reuse a card while streaming");
	} finally { cards.dispose(); }
});

test("transformers run only once, and only the final transformed text is rendered", () => {
	const cards = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		cards.enable(style);
		let changes = 0;
		const component = new AssistantMessageComponent(message(source), false, theme(), "", 1, [
			text => { changes++; return text.replace("python", "bash"); },
			cards.observe,
			text => { changes++; return text.replace("if ready:", "echo ready"); },
		]);
		const result = rows(component).join("\n");
		assert.match(result, /╭─ bash /);
		assert.match(result, /│ echo ready/);
		assert.doesNotMatch(result, /if ready:/);
		rows(component);
		assert.equal(changes, 2, "one pass, no replay for copy or cached renders");
	} finally { cards.dispose(); }
});

test("cards use the declared language without metadata, or a clear interpreter shebang", () => {
	const languages: (string | undefined)[] = [];
	const cards = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		cards.enable(style);
		for (const [info, code, label] of [
			["py title=demo", "print(2)", "python"],
			["bash linenums", "echo ok", "bash"],
			["", "#!/usr/bin/env python3\nprint(2)", "python"],
			["", "#!/bin/bash\necho ok", "bash"],
			["ts", "const a = 1", "typescript"],
			["", "unknown", "code"],
		]) {
			const mdTheme = theme((body, lang) => { languages.push(lang); return body.split("\n"); });
			const component = new AssistantMessageComponent(message("```" + info + "\n" + code + "\n```"), false, mdTheme, "", 1, [cards.observe]);
			assert.ok(rows(component).some(line => line.includes("╭─ " + label + " ")), info || code);
			assert.equal(languages.at(-1), label === "code" ? undefined : label);
		}
	} finally { cards.dispose(); }
});

test("a rejected aliased fence runs only Pi's native highlighter", () => {
	const languages: (string | undefined)[] = [];
	const adapter = createCodeCardRenderer({ Markdown, metrics, isActive: () => true });
	try {
		adapter.enable(style);
		const code = "```js\nunsafe\u202e\n```";
		const component = new AssistantMessageComponent(message(code), false,
			theme((body, lang) => { languages.push(lang); return body.split("\n"); }), "", 1, [adapter.observe]);
		assert.ok(!rows(component).some(line => line.includes("╭─")));
		assert.deepEqual(languages, ["js"]);
	} finally { adapter.dispose(); }
});

test("repeated toggles under another extension's hooks leave it in control and never stack more hooks", () => {
	const md = Markdown.prototype;
	const screen = TuiAltScreen.prototype as unknown as { getActiveSelectionText(): string | undefined };
	const original = md.render, originalCopy = screen.getActiveSelectionText;
	const adapter = createCodeCardRenderer({ Markdown, TuiAltScreen, metrics, isActive: () => true });
	try {
		adapter.enable(style);
		const ours = md.render, ourCopy = screen.getActiveSelectionText;
		const later: typeof original = function (this: Markdown, width) { return ours.call(this, width); };
		const laterCopy = function (this: TuiAltScreen) { return ourCopy.call(this); };
		md.render = later;
		screen.getActiveSelectionText = laterCopy;
		for (let i = 0; i < 10; i++) {
			adapter.disable();
			assert.equal(md.render, later);
			assert.equal(screen.getActiveSelectionText, laterCopy);
			adapter.enable(style);
			assert.equal(md.render, later);
			assert.equal(screen.getActiveSelectionText, laterCopy);
			const component = new AssistantMessageComponent(message(source), false, theme(), "", 1, [adapter.observe]);
			assert.ok(rows(component).some(line => line.includes("╭─ python")));
			const instance = markdownOf(component);
			assert.equal(Object.hasOwn(instance, "renderBlock"), false);
			assert.equal(Object.hasOwn(instance, "renderToken"), false);
		}
	} finally {
		adapter.dispose();
		md.render = original;
		screen.getActiveSelectionText = originalCopy;
	}
});

test("dispose keeps a later wrapper and detaches the old renderer from the forwarding path", () => {
	const proto = Markdown.prototype;
	const original = proto.render;
	let probes = 0;
	const adapter = createCodeCardRenderer({ Markdown, metrics, isActive: () => { probes++; return true; } });
	try {
		assert.equal(adapter.enable(style).ok, true);
		const previous = proto.render;
		const later = function (this: Markdown, width: number) { return previous.call(this, width); };
		proto.render = later;
		adapter.dispose();
		assert.equal(proto.render, later);
		assert.equal(adapter.enable(style).ok, false);
		const md = new Markdown(source, 1, 0, theme(), undefined, { transform: identity });
		assert.deepEqual(md.render(60), new Markdown(source, 1, 0, theme()).render(60));
		assert.equal(probes, 0);
	} finally { proto.render = original; adapter.dispose(); }
});
