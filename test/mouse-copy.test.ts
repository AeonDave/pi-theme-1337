import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { AssistantMessageComponent, UserMessageComponent, initTheme, getMarkdownTheme, InteractiveMode, type ExtensionAPI, type ExtensionContext, type MarkdownTransformer } from "@earendil-works/pi-coding-agent";
import { Box, Container, Markdown, TuiAltScreen, stripTerminalSequences, visibleWidth, type Component, type MarkdownTheme, type Terminal } from "@earendil-works/pi-tui";
import { KeybindingsManager } from "../node_modules/@earendil-works/pi-coding-agent/dist/core/keybindings.js";
import { createChatViewport } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/chat-viewport.js";
import { getEditorTheme, loadThemeFromPath, theme } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { createMermaidMarkdownTransformer } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/mermaid.js";
import { createInteractiveTuiReference } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/tui-renderer.js";
import type { EditorFactory } from "../src/editor.ts";
import { draftCopyRows } from "../src/selection-rows.ts";
import pi1337 from "../src/index.ts";

// Synthetic selections; only the injected transport receives the copied text.
const wrap = `WRAP_START_${"abcdefghijklmnopqrstuvwxyz0123456789_".repeat(13)}WRAP_END`;
const source = [
	"Python case", "", "```python", "   print('ciao')", "   print('mondo')", "```", "",
	"Nested case", "", "```nested", "   if ready:", "       deeper │ literal", "", "   done", "```", "",
	"Wrap case", "", "```wrap", wrap, "```",
].join("\n");
const python = "print('ciao')\nprint('mondo')";
const nested = "if ready:\n    deeper │ literal\n\ndone";
const message: NonNullable<ConstructorParameters<typeof AssistantMessageComponent>[0]> = {
	role: "assistant", content: [{ type: "text", text: source }], api: "openai-responses", provider: "openai", model: "synthetic",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "stop", timestamp: 0,
};
const identity = (text: string) => text;
const markdownTheme: MarkdownTheme = {
	heading: identity, link: identity, linkUrl: identity, code: identity,
	codeBlock: text => `\x1b[32m${text}\x1b[39m`, codeBlockBorder: text => `\x1b[36m${text}\x1b[39m`,
	quote: identity, quoteBorder: identity, hr: identity, listBullet: identity,
	bold: identity, italic: identity, strikethrough: identity, underline: identity,
};

type Point = { x: number; y: number };
class MemoryTerminal implements Terminal {
	columns = 76;
	rows = 48;
	readonly kittyProtocolActive = false;
	private input?: (data: string) => void;
	private resized?: () => void;
	start(input: (data: string) => void, resized: () => void) { this.input = input; this.resized = resized; }
	stop() { this.input = this.resized = undefined; }
	async drainInput() {}
	resize(columns: number) { this.columns = columns; this.resized!(); }
	key(data: string) { this.input!(data); }
	mouse(button: number, { x, y }: Point, suffix: "M" | "m" = "M") {
		assert.ok(this.input, "TuiAltScreen.start must attach terminal input");
		this.input(`\x1b[<${button};${x + 1};${y + 1}${suffix}`);
	}
	write() {}
	moveBy() {}
	hideCursor() {}
	showCursor() {}
	clearLine() {}
	clearFromCursor() {}
	clearScreen() {}
	setTitle() {}
	setProgress() {}
	setProgramStatus() {}
}

type MarkdownCache = { cachedLines?: readonly string[]; cachedTokens?: WeakRef<object>; blocks?: WeakRef<object> };
type FooterFactory = NonNullable<Parameters<ExtensionContext["ui"]["setFooter"]>[0]>;
type CommandHandler = Parameters<ExtensionAPI["registerCommand"]>[1]["handler"];
type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

type Options = { realTheme?: boolean; effects?: boolean; before?: MarkdownTransformer; after?: MarkdownTransformer; onHeaderReset?(): void };

async function withTheme(body: (fixture: ReturnType<typeof setup>) => Promise<void>, options: Options = {}) {
	const stateDir = mkdtempSync(join(tmpdir(), "pi1337-mouse-copy-"));
	const settings = {
		PI_1337_STATE_DIR: stateDir, PI_1337_DISABLE: undefined, PI_1337_THEME: "off", PI_1337_BG: "off",
		PI_1337_HEADER: options.onHeaderReset ? "on" : "off", PI_1337_GIT_STATUS: "off", PI_1337_TITLE: "off",
		PI_1337_DYNAMIC_EFFECTS: options.effects ? "on" : "off", PI_1337_DOOM_FIRE: "on",
	};
	const saved = Object.keys(settings).map(key => [key, process.env[key]] as const);
	const setEnv = (key: string, value: string | undefined) => {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	};
	try {
		for (const [key, value] of Object.entries(settings)) setEnv(key, value);
		const fixture = setup(stateDir, options);
		try { await body(fixture); }
		finally { await fixture.stop(); }
	} finally {
		for (const [key, value] of saved) setEnv(key, value);
		rmSync(stateDir, { recursive: true, force: true });
	}
}

function setup(cwd: string, options: Options) {
	const terminal = new MemoryTerminal();
	const copies: string[] = [];
	const tui = new TuiAltScreen(terminal, false, undefined, {
		mouse: true, copyOnSelect: true,
		copySelection: async text => { copies.push(text); return true; },
	});
	const reference = createInteractiveTuiReference(() => tui);
	const transforms = { count: 0 };
	const transformers: MarkdownTransformer[] = [];
	const handlers = new Map<string, Handler>();
	const commands = new Map<string, CommandHandler>();
	const api = {
		on: (name: string, handler: Handler) => { handlers.set(name, handler); },
		registerCommand: (name: string, { handler }: { handler: CommandHandler }) => { commands.set(name, handler); },
		registerMarkdownTransformer: (transform: MarkdownTransformer) => { transformers.push(transform); },
		registerShortcut() {}, registerToolRenderer() {}, registerEntryRenderer() {},
	} as unknown as ExtensionAPI;
	pi1337(api);
	assert.ok(transformers.length > 0, "pi1337 must register the transformer used by the assistant");
	if (options.before) transformers.unshift(options.before);
	if (options.after) transformers.push(options.after);
	initTheme("dark", false);
	const assistant = new AssistantMessageComponent(message, false, options.realTheme ? getMarkdownTheme() : markdownTheme, "", 1, transformers);
	const slots = Array.from({ length: 7 }, () => new Container());
	const [document, pendingMessages, status, widgetsAbove, editorBox, widgetsBelow, footerSlot] = slots;
	// Pi nests the transcript: header, loaded resources, then the chat messages.
	const header = new Container(), chat = new Container();
	header.addChild({ render: () => [""], invalidate() {} });
	for (const part of [header, new Container(), chat]) document.addChild(part);
	chat.addChild(assistant);
	const { root, transcript } = createChatViewport({
		document, pendingMessages, status, widgetsAbove, editor: editorBox, widgetsBelow, footer: footerSlot,
	});
	for (const slot of slots) tui.addChild(slot);
	tui.setLayoutRoot(root);
	let editorFactory: EditorFactory | undefined;
	let manualCopy: Promise<void> | undefined;
	const footerData = { getGitBranch: () => null, getExtensionStatuses: () => new Map(), getAvailableProviderCount: () => 0, onBranchChange: () => () => {} };
	let footer: ReturnType<FooterFactory> | undefined;
	const ctx = {
		hasUI: true, mode: "tui", cwd, isIdle: () => true, getContextUsage: () => undefined,
		model: options.effects ? { id: "test", provider: "test", reasoning: true } : undefined, thinkingLevel: "low",
		sessionManager: { getLeafId: () => null, getSessionName: () => undefined, getEntries: () => [], buildContextEntries: () => [] },
		ui: {
			theme: options.effects ? loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), "truecolor") : theme,
			notify() {}, setWorkingVisible() {}, setHiddenThinkingLabel() {},
			setEditorComponent(factory?: EditorFactory) {
				editorBox.clear();
				editorFactory = factory;
			},
			getEditorComponent: () => editorFactory,
			setHeader(factory: Parameters<ExtensionContext["ui"]["setHeader"]>[0]) {
				if (factory) factory(tui, theme);
				else options.onHeaderReset?.();
			},
			setFooter(factory: FooterFactory | undefined) {
				footer?.dispose?.();
				footerSlot.clear();
				footer = factory?.(reference, theme, footerData);
				if (footer) footerSlot.addChild(footer);
			},
		},
	} as unknown as ExtensionContext;
	async function emit(name: string) {
		const handler = handlers.get(name);
		assert.ok(handler, `pi1337 must register ${name}`);
		await handler({ type: name, reason: "startup" }, ctx);
	}
	function frame() {
		tui.renderNow();
		return tui.getScreenLines();
	}
	function screen() { return frame().map(stripTerminalSequences); }
	function markdownCache() {
		const { markdownSlots } = assistant as unknown as { markdownSlots: { markdown: MarkdownCache }[] };
		assert.equal(markdownSlots.length, 1);
		return markdownSlots[0].markdown;
	}
	tui.start();
	transformers.push(text => { transforms.count++; return text; });
	return {
		screen, transforms,
		async activate() {
			await emit("session_start");
			assert.ok(footer, "the active footer factory must bind this real TUI");
			const lines = screen();
			for (const language of ["python", "nested", "wrap"]) point(lines, `╭─ ${language} `);
			const md = markdownCache();
			assert.ok(md.cachedTokens instanceof WeakRef && md.blocks instanceof WeakRef, "native render populated both weak caches");
		},
		async toggleOff() {
			const toggle = commands.get("theme-1337");
			assert.ok(toggle);
			await toggle("", ctx as Parameters<CommandHandler>[1]);
			assert.equal(footer, undefined, "toggle-off must unmount the custom footer");
		},
		resize(columns: number, rows = terminal.rows) {
			terminal.rows = rows;
			terminal.resize(columns);
		},
		widgetsAbove, widgetsBelow, editorBox,
		run: () => emit("agent_start"),
		draft(text: string) {
			assert.ok(editorFactory);
			const editor = editorFactory(reference, getEditorTheme(), new KeybindingsManager());
			// Exercise Pi's selection-first keyboard command through CustomEditor.
			// Trap the whole-reply fallback before it can touch a real clipboard.
			editor.onAction("app.message.copy", () => {
				manualCopy = Reflect.get(InteractiveMode.prototype, "handleCopyCommand").call({
					ui: reference,
					session: { getLastAssistantText() { assert.fail("must not copy the last reply for a draft selection"); } },
				}, { preferSelection: true });
			});
			editorBox.clear();
			editorBox.addChild(editor);
			tui.setFocus(editor);
			editor.setText(text);
			return editor;
		},
		scrollTo(row: number) {
			transcript.scrollTo(row);
			const lines = screen();
			assert.equal(transcript.scrollTop, row);
			return lines;
		},
		replace(text: string, streaming = false) {
			assistant.updateContent({ ...message, content: [{ type: "text", text }] }, streaming);
			return screen();
		},
		appendBox(child: Component = { render: () => ["tool output"], invalidate() {} }, paddingY = 1) {
			const box = new Box(1, paddingY);
			box.addChild(child);
			chat.addChild(box);
			return screen();
		},
		append(text: string) {
			chat.addChild(new AssistantMessageComponent({ ...message, content: [{ type: "text", text }] }, false, markdownTheme, "", 1, transformers));
			return screen();
		},
		user(text: string, padding = 2) {
			chat.clear();
			chat.addChild(new UserMessageComponent(text, getMarkdownTheme(), padding, transformers));
			return screen();
		},
		async collect() {
			assert.ok(global.gc);
			const md = markdownCache();
			const lines = md.cachedLines;
			await setImmediate();
			global.gc();
			assert.equal(md.cachedTokens?.deref(), undefined);
			assert.equal(md.blocks?.deref(), undefined);
			assert.equal(md.cachedLines, lines);
		},
		loseWeakCaches() {
			tui.resetTextSelection();
			const before = frame();
			const md = markdownCache();
			const cachedLines = md.cachedLines;
			assert.ok(cachedLines?.length, "must simulate cache loss on a painted Markdown component");
			// Never deref or pin either native target. Keep the existing render warm.
			md.cachedTokens = undefined;
			md.blocks = undefined;
			assert.deepEqual(frame(), before, "losing the weak caches must not change the screen");
			assert.equal(md.cachedLines, cachedLines, "the same native rendered lines must remain cached");
			assert.equal(md.cachedTokens, undefined);
			assert.equal(md.blocks, undefined);
		},
		limitSelectionWidth(cells: number) {
			const getColumns = Reflect.get(tui, "getSelectionColumns");
			Object.defineProperty(tui, "getSelectionColumns", { value(...args: unknown[]) {
				const { start, end } = getColumns.apply(tui, args);
				return { start, end: Math.min(start + cells, end) };
			} });
		},
		withNativeTextFilter(transform: (native: string, screen: TuiAltScreen) => string) {
			const proto = TuiAltScreen.prototype as unknown as { getActiveSelectionText(this: TuiAltScreen): string | undefined };
			const original = proto.getActiveSelectionText;
			proto.getActiveSelectionText = function () {
				const text = original.call(this);
				return text && this === tui ? transform(text, tui) : text;
			};
			return () => { proto.getActiveSelectionText = original; };
		},
		async drag(from: Point, to: Point, expected: string | undefined, automatic = true) {
			tui.setCopyOnSelect(automatic);
			tui.resetTextSelection();
			const before = copies.length;
			terminal.mouse(0, from);
			tui.renderNow();
			terminal.mouse(32, to);
			tui.renderNow();
			assert.equal(copies.length, before, "press and motion must not write to the clipboard");
			terminal.mouse(0, to, "m");
			await setImmediate();
			if (!automatic) {
				assert.equal(copies.length, before, "respect Pi's copy-on-select setting");
				if (editorBox.children.length) {
					manualCopy = undefined;
					terminal.key("\x18"); // Pi's default app.message.copy binding
					assert.ok(manualCopy, "the real keybinding must reach Pi's copy handler");
					await manualCopy;
				} else assert.ok(await tui.copyActiveSelectionToClipboard());
			}
			if (expected === undefined) {
				assert.equal(copies.length, before, "padding alone must not write to the clipboard");
				return;
			}
			assert.equal(copies.length, before + 1, "each copy must invoke the injected clipboard callback exactly once");
			assert.equal(copies[before], expected);
		},
		async stop() {
			try { await emit("session_shutdown"); }
			finally { tui.stop(); }
		},
	};
}

function point(lines: string[], needle: string, at: "start" | "end" | "left-edge" = "start"): Point {
	const y = lines.findIndex(line => line.includes(needle));
	assert.notEqual(y, -1, `expected a visible ${JSON.stringify(needle)}\n${lines.join("\n")}`);
	const x = visibleWidth(lines[y].slice(0, lines[y].indexOf(needle)));
	return { y, x: at === "left-edge" ? 0 : x + (at === "end" ? visibleWidth(needle) - 1 : 0) };
}

type Gesture = { name: string; from: string; to: string; expected: string; left?: boolean; reverse?: boolean };
const gestures: Gesture[] = [
	{ name: "prose is unchanged", from: "Python case", to: "Python case", expected: "Python case" },
	{ name: "Python drops its common margin", from: "print('ciao')", to: "print('mondo')", expected: python, left: true },
	{ name: "nested code preserves relative indent, literal rail and blank line", from: "if ready:", to: "done", expected: nested, left: true },
	{ name: "hard wrap rejoins one logical line", from: "WRAP_START_", to: "WRAP_END", expected: wrap, left: true },
	{ name: "partial forward drag cuts both code endpoints", from: "ready:", to: "   do", expected: "ready:\n    deeper │ literal\n\ndo" },
	{ name: "partial reverse drag returns the same source interval", from: "ready:", to: "   do", expected: "ready:\n    deeper │ literal\n\ndo", reverse: true },
];

function endpoints(lines: string[], gesture: Gesture): [Point, Point] {
	const start = point(lines, gesture.from, gesture.left ? "left-edge" : "start");
	const end = point(lines, gesture.to, "end");
	return gesture.reverse ? [end, start] : [start, end];
}

test("1337 mouse copy works repeatedly on the same assistant before and after native weak cache loss", async (t: TestContext) => {
	await withTheme(async fixture => {
		await fixture.activate();
		for (const afterLoss of [false, true]) {
			for (const gesture of gestures) {
				await t.test(`${afterLoss ? "after cache loss" : "warm"}: ${gesture.name}`, async () => {
					if (afterLoss) fixture.loseWeakCaches();
					await fixture.drag(...endpoints(fixture.screen(), gesture), gesture.expected);
				});
			}
		}
	});
});

test("1337 mouse copy uses the resized card's current row geometry", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const [fromWide, toWide] = endpoints(fixture.screen(), gestures[3]);
		fixture.resize(36); // narrower hard wrap, with the end landmark still on one row
		const [from, to] = endpoints(fixture.screen(), gestures[3]);
		assert.ok(to.y - from.y > toWide.y - fromWide.y, "the same code must occupy more screen rows after resize");
		fixture.loseWeakCaches();
		await fixture.drag(from, to, wrap);
	});
});

test("prose copy restores non-ASCII whitespace trimmed at a ten-column wrap", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(12);
	for (const gap of ["\u00a0", "\u2003", " \u00a0 "]) {
		const text = `123456789${gap}abcdefghij`;
		const lines = fixture.replace(text);
		const start = point(lines, "123456789"), end = point(lines, "abcdefghij", "end");
		assert.ok(end.y > start.y);
		await fixture.drag(start, end, text);
	}
}));

// Pi breaks words only at a space, so the other whitespace can also open a row.
for (const [head, gap] of [["1234567890", "\u00a0"], ["123456789", " \u00a0"], ["123456789", "\u00a0\u00a0"]] as const) {
	test(`prose copy keeps whitespace that opens a wrapped row: ${JSON.stringify(gap)} after ${head.length} columns`, () => withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(12);
		const text = `${head}${gap}abcdefghi`;
		const lines = fixture.replace(text);
		const start = point(lines, head), end = point(lines, "abcdefghi", "end");
		assert.ok(end.y > start.y);
		await fixture.drag(start, end, text);
	}));
}

test("wrapped formatted prose preserves source breaks, not display margins or wrap breaks", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(36);
		const lines = fixture.replace("Start with **bold** and `code` and enough words to reach the next screen row.\nReal newline.\n\nLast paragraph.");
		const a = point(lines, "Start", "left-edge"), b = point(lines, "Last paragraph.", "end");
		assert.ok(b.y - a.y >= 4);
		fixture.loseWeakCaches();
		await fixture.drag(a, b, "Start with bold and code and enough words to reach the next screen row.\nReal newline.\n\nLast paragraph.");
	});
});

test("Pi user prose and list continuations are not physical terminal rows", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(36);
		const line = "First item with a long continuation that spans several lines and stops here.";
		const list = fixture.replace(`- ${line}\n- Second item.`);
		await fixture.drag(point(list, "First", "left-edge"), point(list, "Second item.", "end"), `- ${line}\n- Second item.`);
		const user = fixture.user(line);
		await fixture.drag(point(user, "First", "left-edge"), point(user, "here.", "end"), line);
	});
});

const long = "is a sentence with enough words to need several rows here";
for (const [name, text, expected] of [
	["a loose numbered list", `1. **First**: ${long}.\n\n2. Second ${long}.`, `1. First: ${long}.\n\n2. Second ${long}.`],
	["loose checkboxes", `- [x] Done ${long}.\n\n- [ ] Next ${long}.`, `- [x] Done ${long}.\n\n- [ ] Next ${long}.`],
	["a nested list", `- Parent ${long}.\n  - Child ${long}.`, `- Parent ${long}.\n    - Child ${long}.`],
	["an item with code", `1. Run ${long}:\n\n   \`\`\`sh\n   npm test\n   \`\`\``, `1. Run ${long}:\n\n   \`\`\`sh\n     npm test\n   \`\`\``],
	["a quotation", `> Quoted │ ${long}.`, `│ Quoted │ ${long}.`],
	["a paragraph that starts with a rail", `│ literal ${long} │ end.`, `│ literal ${long} │ end.`],
] as const) {
	test(`display wraps never become line breaks in the copy: ${name}`, () => withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(36);
		for (const show of [() => fixture.replace(text), () => fixture.user(text, 1)]) {
			const lines = show();
			const first = lines.findIndex(line => line.includes(expected.slice(0, 6)));
			const last = lines.findLastIndex(line => /[\w`.]/.test(line));
			assert.ok(first >= 0 && last - first >= 2, "must actually wrap");
			await fixture.drag({ x: 0, y: first }, { x: 35, y: last }, expected);
		}
	}));
}

test("a reply still streaming copies without display wraps too", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(36);
	const text = `- Item ${long}.\n\n\`\`\`txt\nunfinished`;
	const lines = fixture.replace(text, true);
	assert.ok(!lines.some(line => line.includes("╭─ txt")), "no card before the fence is final");
	await fixture.drag(point(lines, "- Item", "left-edge"), point(lines, "unfinished", "end"), `- Item ${long}.\n\n\`\`\`txt\n  unfinished`);
}));

test("a fence too large for a card does not cost its message the clean copy", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(36);
	// Highlighting multiplies the bytes, so only the painted fence is over budget.
	const json = "[" + Array.from({ length: 700 }, (_, i) => i % 10).join(",") + "]";
	const lines = fixture.replace(`Intro ${long}.\n\n\`\`\`json\n${json}\n\`\`\`\n\nOutro ${long}.`);
	assert.ok(!lines.some(line => line.includes("╭─ json")), "Pi's own fence");
	await fixture.drag(point(lines, "Outro", "left-edge"), point(lines, "here.", "end"), `Outro ${long}.`);
}, { realTheme: true }));

test("Markdown inside another extension's padded box does not cost a card its clean copy", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.replace("```txt\nstart\nend\n```");
	const lines = fixture.appendBox(new Markdown("tool **output**", 0, 0, markdownTheme), 0);
	await fixture.drag(point(lines, "start"), point(lines, "tool output", "end"), "start\nend\n tool output");
}));

test("literal rails inside a quotation are never taken for its border", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(36);
	const text = "a".repeat(32) + " " + "│ ".repeat(17) + "x";
	const lines = fixture.replace("> " + text);
	const last = point(lines, "│ │ x", "end");
	await fixture.drag({ ...last, x: 0 }, last, "│ x");
	await fixture.drag(point(lines, "aaaa"), last, text);
}));

test("a transformer that changes its answer cannot change what is copied", async () => {
	let calls = 0;
	await withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(16);
		calls = 0;
		const lines = fixture.replace("x");
		// Another run would paint the same rows with a line break the screen never had.
		await fixture.drag(point(lines, "abcdefghij"), point(lines, "K"), "abcdefghij │\n │ K");
	}, { before: text => text === "x" ? "```txt\nabcdefghij" + (calls++ ? "\n" : "") + "K\n```" : text });
});

test("copying beside a huge table does not lay the table out unwrapped", () => withTheme(async fixture => {
	await fixture.activate();
	const table = "| a | b |\n|---|---|\n| " + "x".repeat(20_000) + " | y |\n" + "| s | t |\n".repeat(2_000);
	for (const block of [table, "> " + table.trim().replaceAll("\n", "\n> ")]) {
		fixture.replace(block + "\n\nOutro here.");
		const lines = fixture.screen();
		let widest = 0;
		const repeat = String.prototype.repeat;
		String.prototype.repeat = function (count) { widest = Math.max(widest, count); return repeat.call(this, count); };
		try { await fixture.drag(point(lines, "Outro"), point(lines, "here.", "end"), "Outro here."); }
		finally { String.prototype.repeat = repeat; }
		assert.ok(widest < 1_000, `padded a cell by ${widest} columns`);
	}
}));

test("the copy map is built for a gesture, never for a paint", () => withTheme(async fixture => {
	const runs = fixture.transforms;
	await fixture.activate();
	const lines = fixture.replace("Some prose here.\n\n```txt\nfirst\nsecond\n```");
	const painted = runs.count;
	for (let i = 0; i < 10; i++) fixture.screen();
	assert.equal(runs.count, painted, "warm frames do no work");
	await fixture.drag(point(lines, "first"), point(lines, "second", "end"), "first\nsecond");
	assert.ok(runs.count > painted, "the selected message is laid out again off screen");
	// Row 0 shows Pi's own "Copied!" notice.
	assert.deepEqual(fixture.screen().slice(1, 8), lines.slice(1, 8), "and the painted one is untouched");
}));

for (const padding of [0, 1, 2]) {
	test(`sent prompt: just > and clean copy across resize and replies (padding ${padding})`, () => withTheme(async fixture => {
		await fixture.activate();
		const text = "Check │ this code with a long sentence that wraps.\n\nKeep the > here.";
		fixture.resize(55);
		fixture.user(text, padding);
		fixture.resize(36);
		const lines = fixture.screen();
		const top = point(lines, "╭─ > "), bottom = point(lines, "╰─", "end");
		assert.match(lines[top.y].trim(), /^╭─ > ─+╮$/);
		assert.ok(lines[bottom.y].includes("╯"));
		await fixture.drag(top, bottom, text);
		await fixture.drag(point(lines, "> here", "end"), point(lines, "│ this"), text.slice(6, -1), false);
		const mixed = fixture.append("Answer.");
		await fixture.drag(top, point(mixed, "Answer.", "end"), text + "\n\nAnswer.");
	}));
}

test("the sent prompt frame does not leak into copy around quotes or native code fences", () => withTheme(async fixture => {
	await fixture.activate();
	const lines = fixture.user("Intro\n\n> note\n\n```js\n  a()\n```", 1);
	assert.equal(lines.filter(line => line.includes("╭")).length, 1);
	await fixture.drag(point(lines, "╭─ > "), point(lines, "╰─", "end"), "Intro\n\n│ note\n\n```js\n    a()\n```");
}));

test("same pixels with different line breaks use the latest render", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const word = "a".repeat(70);
		for (const separator of ["", "\n", ""]) {
			const body = word + separator + "end";
			const lines = fixture.replace("```txt\n" + body + "\n```");
			await fixture.drag(point(lines, "aaaa"), point(lines, "end", "end"), body);
		}
	});
});

for (const stale of [false, true]) test(stale ? "a mismatched document width preserves native selection" :
	"a changed native selection result wins over our interpretation", async () => {
	await withTheme(async fixture => {
		let selected: string | undefined;
		const restore = fixture.withNativeTextFilter((text, tui) => {
			selected = text;
			if (!stale) return "host selection";
			const frame = Reflect.get(tui, "currentLayout");
			frame.root.children[0].children[0].rect.width--;
			return text;
		});
		try {
			await fixture.activate();
			const lines = fixture.screen();
			const [from, to] = endpoints(lines, gestures[1]);
			const native = lines[from.y].trimEnd() + "\n" + lines[to.y].slice(0, to.x + 1);
			await fixture.drag(from, to, stale ? native : "host selection");
			assert.equal(selected, native);
		} finally {
			try { await fixture.toggleOff(); } finally { restore(); }
		}
	});
});

test("a host clipping intermediate rows never copies beyond the selected cells", () => withTheme(async fixture => {
	await fixture.activate();
	const lines = fixture.replace("```txt\nfirst\nsecond\nthird\n```");
	fixture.limitSelectionWidth(5);
	const from = point(lines, "first", "left-edge"), to = point(lines, "third", "end");
	await fixture.drag(from, to, lines.slice(from.y, to.y + 1).map(line => line.slice(0, 5)).join("\n"));
}));

test("copy an unsent draft across centered rails, preserving indentation and blank lines", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(150);
	const text = "first draft line  \n    literal │ and ›\n\n  final draft line";
	const editor = fixture.draft(text);
	const lines = fixture.screen();
	const start = point(lines, "first draft line", "left-edge");
	const end = { ...point(lines, "final draft line"), x: 149 };
	assert.ok(lines[start.y].startsWith(" ".repeat(25) + "│"));
	await fixture.drag(start, end, text);
	await fixture.drag(end, start, text, false);
	assert.equal(editor.getText(), text);
}));

test("manual draft copy keeps selected indentation but never copies another reply for empty padding", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.draft("    indented draft");
	const at = point(fixture.screen(), "indented draft");
	await fixture.drag({ ...at, x: at.x - 4 }, { ...at, x: at.x - 2 }, "   ", false);
	await fixture.drag({ ...at, x: at.x + 20 }, { ...at, x: at.x + 24 }, undefined, false);
	await fixture.drag({ ...at, x: 0 }, { ...at, x: at.x - 5 }, undefined, false);
	await fixture.drag({ ...at, x: at.x + 20 }, { ...at, x: 75 }, undefined);
}));

test("draft copy rejoins display wraps, not real newlines, and clips both Unicode endpoints", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(44);
	const middle = "界🙂e\u0301 " + "abc ".repeat(20) + "end\n  second";
	fixture.draft("skip " + middle + " omitted");
	const lines = fixture.screen();
	const from = point(lines, "界🙂"), to = point(lines, "second", "end");
	assert.ok(to.y - from.y >= 3);
	await fixture.drag(from, to, middle);
}));

test("copy the draft from border to border, excluding status, bash sigil, spinner and widgets", () => withTheme(async fixture => {
	await fixture.activate();
	const text = "!!echo test\n    $ literal │   ";
	const editor = fixture.draft(text);
	fixture.widgetsAbove.addChild({ render: () => ["above the draft"], invalidate() {} });
	fixture.widgetsBelow.addChild({ render: () => ["below the draft"], invalidate() {} });
	await fixture.run();
	for (const [width, padding] of [[145, 0], [33, 2], [80, 1]]) {
		fixture.resize(width);
		editor.setPaddingX(padding);
		const lines = fixture.screen();
		const top = point(lines, "above the draft").y + 1;
		const bottom = point(lines, "below the draft").y - 1;
		assert.ok(lines[top].includes("╭"));
		assert.ok(lines[bottom].includes("╰"));
		assert.ok(lines[top + 1].includes("│ $"));
		await fixture.drag({ x: 0, y: top }, { x: width - 1, y: bottom }, text);
	}
}));

test("draft copy follows the painted frame below a live effect strip", () => withTheme(async fixture => {
	await fixture.activate();
	const text = "first row\n  second row";
	fixture.draft(text);
	await fixture.run();
	const lines = fixture.screen();
	const top = point(lines, "first row").y - 1;
	const bottom = lines.findLastIndex(line => line.includes("╰"));
	assert.match(lines[top - 1], /[▄▀█]/, "Doom fire must be visible above the draft");
	assert.match(lines[top], /╭/);
	await fixture.drag({ x: 0, y: top }, { x: 75, y: bottom }, text);
	await fixture.drag(point(lines, "second", "end"), point(lines, "row"), "row\n  second");
}, { effects: true }));

test("draft copy clips a scrolled window and rejoins only the visible part of a long line", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.resize(44);
	const text = "hidden\n" + "repeat\n".repeat(18) + "v".repeat(525) + "\n  visible end";
	fixture.draft(text);
	const lines = fixture.screen();
	const top = lines.findLastIndex(line => line.includes("╭")) + 1;
	const last = point(lines, "visible end").y;
	assert.ok(lines[top].includes("↑"));
	const count = lines.slice(top, last).join("").split("v").length - 1;
	assert.ok(count > 0 && count < 525);
	await fixture.drag({ y: top, x: 0 }, { y: last, x: 43 }, "v".repeat(count) + "\n  visible end");
}));

test("a scrolled whitespace-only wrap must not import spaces from the hidden row", () => {
	// At width 4, "ab  " is offscreen. The next painted row looks like
	// four spaces but two of them are padding.
	assert.equal(draftCopyRows(["ab    next"], ["    ", "next"], 0, { row: 1, line: 0, start: 6 }), undefined);
});

test("a clipped editor dock maps the actual painted rows, not its hidden prefix", () => withTheme(async fixture => {
	await fixture.activate();
	const text = Array.from({ length: 10 }, (_, i) => "row-" + i).join("\n");
	fixture.draft(text);
	fixture.resize(60, 5);
	const lines = fixture.screen();
	const visible = lines.flatMap(line => line.match(/row-\d/g) ?? []);
	assert.ok(visible.length >= 2 && visible.length < 5, lines.join("\n"));
	assert.equal(visible.at(-1), "row-9");
	await fixture.drag(point(lines, visible[0], "left-edge"), point(lines, "row-9", "end"), visible.join("\n"));
}));

test("a draft with autocomplete copies suggestions only when explicitly selected", () => withTheme(async fixture => {
	await fixture.activate();
	const editor = fixture.draft("before\n@");
	editor.setAutocompleteProvider({
		triggerCharacters: ["@"],
		async getSuggestions() { return { prefix: "@", items: [{ value: "@first", label: "SUGGEST_ONE" }, { value: "@second", label: "SUGGEST_TWO" }] }; },
		applyCompletion(lines, cursorLine, cursorCol) { return { lines, cursorLine, cursorCol }; },
	});
	editor.handleInput("\t");
	await setImmediate();
	const lines = fixture.screen();
	assert.ok(editor.isShowingAutocomplete() && lines.some(s => s.includes("SUGGEST_ONE")));
	const start = point(lines, "before", "left-edge");
	await fixture.drag(start, point(lines, "@"), "before\n@");
	const end = point(lines, "SUGGEST_ONE", "end");
	await fixture.drag(start, end, "before\n@\n" + lines[end.y].slice(0, end.x + 1));
}));

test("only copy reads the draft line map, never expanding a folded paste", () => withTheme(async fixture => {
	await fixture.activate();
	const editor = fixture.draft("before ");
	const hidden = "not visible ".repeat(120);
	editor.handleInput("\x1b[200~" + hidden + "\x1b[201~");
	editor.insertTextAtCursor(" after");
	assert.ok(editor.getExpandedText().includes(hidden));
	const read = editor.getLines.bind(editor);
	let reads = 0;
	editor.getLines = () => { reads++; return read(); };
	editor.getExpandedText = () => { throw new Error("mouse copy must not expand hidden pastes"); };
	const lines = fixture.screen();
	for (let i = 0; i < 10; i++) fixture.screen();
	assert.equal(reads, 0);
	const from = point(lines, "[paste #");
	await fixture.drag(from, point(lines, " after", "end"), editor.getText().slice("before ".length));
	await fixture.drag(from, { ...from, x: from.x + 5 }, "[paste");
	assert.equal(reads, 2);
}));

test("a visually identical replacement editor is never treated as our draft", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.draft("an unsent line\nnext line");
	const lines = fixture.screen();
	const a = point(lines, "an unsent line", "left-edge"), b = point(lines, "next line", "end");
	const top = a.y - 1;
	fixture.editorBox.clear();
	fixture.editorBox.addChild({ render: () => lines.slice(top), invalidate() {} });
	assert.deepEqual(fixture.screen(), lines);
	await fixture.drag(a, b, lines[a.y].trimEnd() + "\n" + lines[b.y].slice(0, b.x + 1));
}));

test("a header-only selection still belongs to Pi when copying manually", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const lines = fixture.screen();
		const title = point(lines, "╭─ python");
		const label = { ...title, x: title.x + 3 };
		await fixture.drag(label, { ...label, x: label.x + 5 }, "python", false);
	});
});

test("explicit Pi selection copy also works when auto-copy is disabled", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		await fixture.drag(...endpoints(fixture.screen(), gestures[1]), python, false);
	});
});

test("copy uses document rows while scrolled away from both ends", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		fixture.replace("before\n".repeat(55) + source + "\n\n" + "after\n".repeat(55));
		const lines = fixture.scrollTo(52);
		fixture.loseWeakCaches();
		await fixture.drag(...endpoints(lines, gestures[2]), nested);
	});
});

test("frame endpoints, mixed selections, duplicate cards, tabs and wide characters", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const body = "first\n\t界🙂e\u0301 │  \nlast";
		const card = "```txt\n" + body + "\n```";
		const lines = fixture.replace(`Intro\n\n${card}\n\n${card}\n\nOutro`);
		fixture.loseWeakCaches();
		await fixture.drag(point(lines, "╭─ txt"), point(lines, "╰─", "end"), body);
		await fixture.drag(point(lines, "Intro"), point(lines, "Outro", "end"), `Intro\n\n${body}\n\n${body}\n\nOutro`);
		await fixture.drag(point(lines, "界"), point(lines, "e\u0301", "end"), "界🙂e\u0301");
	});
});

test("reused paragraph tokens with different successors keep their own row counts", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const prefix = "Repeat\n- item\n\nRepeat\n# Heading\n\n";
		fixture.replace(prefix + "Tail");
		const lines = fixture.replace(prefix + "Changed");
		await fixture.drag(point(lines, "Repeat", "left-edge"), point(lines, "Repeat", "end"), "Repeat");
	});
});

for (const separate of [false, true]) test(`code into ${separate ? "another reply" : "adjacent prose"} omits chrome`, async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const card = "```txt\nstart\nend\n```";
		let lines = fixture.replace(separate ? card : `${card}\nAfter.`);
		if (separate) lines = fixture.append("After.");
		await fixture.drag(point(lines, "start"), point(lines, "After.", "end"), "start\nend\n\nAfter.");
	});
});

test("a padded foreign box keeps its native cells beside selected code", () => withTheme(async fixture => {
	await fixture.activate();
	fixture.replace("```txt\nstart\nend\n```");
	const lines = fixture.appendBox();
	await fixture.drag(point(lines, "start"), point(lines, "tool output", "end"), "start\nend\n\n tool output");
}));

test("a partial tab copies just the selected spaces without dropping the card map", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const lines = fixture.replace("```txt\nstart\n\tmiddle\nend\n```");
		const from = point(lines, "middle");
		await fixture.drag({ ...from, x: from.x - 2 }, point(lines, "end", "end"), "  middle\nend");
	});
});

// Keep these on the actual Pi theme: ANSI transitions affect grapheme boundaries.
for (const [name, text, expected] of [
	["task", "- [x] First item with enough words to wrap across several rows.", "- [x] First item with enough words to wrap across several rows."],
	["literal checkbox", "- `[x]` First item with enough words to wrap across several rows.", "- [x] First item with enough words to wrap across several rows."],
	["mixed tasks", "- [ ] WAIT for the rest of the very long line to wrap.\n- [x] GO", "- [ ] WAIT for the rest of the very long line to wrap.\n- [x] GO"],
	["wrap-only blank row", "`  " + "a".repeat(80) + "`", "a".repeat(80)],
] as const) {
	test(`logical mouse copy: ${name}`, () => withTheme(async fixture => {
		await fixture.activate();
		fixture.resize(36);
		const lines = fixture.replace(text);
		const first = lines.findIndex(line => line.trim());
		const last = lines.findLastIndex(line => line.trim());
		assert.ok(first >= 0 && last > first, "must actually wrap");
		await fixture.drag({ y: first, x: lines[first].search(/\S/) }, { y: last, x: visibleWidth(lines[last].trimEnd()) - 1 }, expected);
	}, { realTheme: true }));
}

test("selection columns follow Pi's painted ANSI runs, not resegmented plain text", () => withTheme(async fixture => {
	await fixture.activate();
	const lines = fixture.replace("`🇺`🇸AB");
	const y = point(lines, "AB").y;
	// Each separately styled regional indicator occupies two cells in Pi's mouse ruler.
	await fixture.drag({ x: 5, y }, { x: 6, y }, "AB");
	await fixture.drag({ x: 6, y }, { x: 5, y }, "AB");
}, { realTheme: true }));

const recipe = "all:\n\techo hello";
const makefile = "```makefile\n" + recipe + "\n```";
for (const [name, text, options] of [
	["CRLF", makefile.replaceAll("\n", "\r\n"), {}],
	["CRLF and Pi's built-in Mermaid transformer", makefile.replaceAll("\n", "\r\n"), { before: createMermaidMarkdownTransformer({ getMode: () => "streaming" }) }],
	["hidden comment", "<!-- note -->\n\n" + makefile, {}],
	["duplicate reference definitions", "[ref]: /one\n[ref]: /two\n\n" + makefile, {}],
	["a dropped reference and trailing prose", "[ref]: /one\n\n[REF]: /two\n\n" + makefile + "\n\nAfter.", {}],
	["spaces after a comment", "<!-- note --> \n\n" + makefile, {}],
	["whitespace-only line", "<!-- note -->\n  \n" + makefile, {}],
	["visible HTML with a tab", "<!-- c --> see\tbelow\n\n" + makefile, {}],
	["a hidden copy with spaces", "<!--\n" + makefile.replace("\t", "   ") + "\n-->\n\n" + makefile, {}],
	["indented fence", "Intro\n\n" + makefile.replace(/^/gm, "  "), {}],
	["a preceding transformer", "Intro\n\n" + makefile, { before: (s: string) => s.replace("Intro", "Changed") }],
	["a following transformer", "Intro\n\n" + makefile, { after: (s: string) => s.replace("Intro", "Changed") }],
	["transformed code", makefile.replace("hello", "hidden"), { after: (s: string) => s.replace("hidden", "hello") }],
] as const) {
	test(`Makefile keeps its tab: ${name}`, () => withTheme(async fixture => {
		await fixture.activate();
		const lines = fixture.replace(text);
		const start = point(lines, "╭─ makefile");
		const end = point(lines, "╰─", "end");
		fixture.loseWeakCaches();
		await fixture.drag(start, end, recipe);
	}, options));
}

test("streaming stays native and the final reply has a live selection map without a manual invalidate", () => withTheme(async fixture => {
	await fixture.activate();
	const end = makefile + "\n\nTail";
	for (const delta of ["T", "Ta", "Tai", "Tail"]) {
		const streaming = fixture.replace(makefile + "\n\n" + delta, true);
		assert.ok(streaming.some(line => line.includes("```makefile")));
		assert.ok(!streaming.some(line => line.includes("╭─ makefile")));
	}
	const lines = fixture.replace(end);
	await fixture.drag(point(lines, "╭─ makefile"), point(lines, "Tail", "end"), recipe + "\n\nTail");
}, { realTheme: true, before: createMermaidMarkdownTransformer({ getMode: () => "streaming" }) }));

test("identical-looking cards preserve tabs by occurrence, not by their normalized text", () => withTheme(async fixture => {
	await fixture.activate();
	const spaces = recipe.replace("\t", "   ");
	for (const gap of ["", "[ref]: /one\n[ref]: /two\n\n"]) {
		const lines = fixture.replace(gap + "Intro\n\n" + makefile + "\n\n" + makefile.replace("\t", "   ") + "\n\nEnd");
		await fixture.drag(point(lines, "Intro"), point(lines, "End", "end"), "Intro\n\n" + recipe + "\n\n" + spaces + "\n\nEnd");
	}
}));

test("a reused first occurrence keeps its original spacer when the same block is appended with a new successor", () => withTheme(async fixture => {
	await fixture.activate();
	const initial = "Repeat\n- first\n\n" + makefile;
	fixture.replace(initial);
	const lines = fixture.replace(initial + "\n\nRepeat\n# Next");
	await fixture.drag(point(lines, "╭─ makefile"), point(lines, "╰─", "end"), recipe);
}));

// The standard suite simulates eviction deterministically. With --expose-gc,
// additionally prove that the real targets can die without breaking copy.
if (global.gc) test("real GC between paint and repeated drags", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		await fixture.collect();
		for (const gesture of gestures) await fixture.drag(...endpoints(fixture.screen(), gesture), gesture.expected);
	});
});

test("a mixed selection copies only the selected cells of a quotation", () => withTheme(async fixture => {
	await fixture.activate();
	const lines = fixture.replace("```txt\nkeep  \n```\n\n> alpha beta");
	const from = point(lines, "keep"), to = point(lines, "alpha ", "end");
	await fixture.drag(from, to, "keep  \n\n│ alpha ");
}));

test("the two adapters are already detached when another UI slot is reset", async () => {
	const md = Markdown.prototype;
	const screen = TuiAltScreen.prototype as unknown as { getActiveSelectionText(): string | undefined };
	const before = [md.render, screen.getActiveSelectionText];
	let during: unknown[] | undefined;
	await withTheme(async fixture => {
		await fixture.activate();
		assert.notEqual(md.render, before[0]);
		assert.notEqual(screen.getActiveSelectionText, before[1]);
	}, { onHeaderReset() { during = [md.render, screen.getActiveSelectionText]; } });
	assert.deepEqual(during, before);
	assert.deepEqual([md.render, screen.getActiveSelectionText], before);
});

test("toggle-off restores stock Pi rendering and mouse copy on the already-painted assistant", async () => {
	await withTheme(async fixture => {
		const stock = fixture.screen();
		point(stock, "```python");
		await fixture.activate();
		await fixture.toggleOff();
		const restored = fixture.screen();
		assert.deepEqual(restored, stock);
		await fixture.drag(...endpoints(restored, gestures[1]), "      print('ciao')\n      print('mondo')");
	});
});
