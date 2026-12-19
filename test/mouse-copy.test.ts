import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { AssistantMessageComponent, UserMessageComponent, initTheme, getMarkdownTheme, VERSION, type ExtensionAPI, type ExtensionContext, type MarkdownTransformer } from "@earendil-works/pi-coding-agent";
import { Container, ScrollView, TuiAltScreen, VStack, stripTerminalSequences, visibleWidth, type MarkdownTheme, type Terminal } from "@earendil-works/pi-tui";
import pi1337 from "../src/index.ts";

// The three synthetic blocks from the Windows mouse-copy reproduction.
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

async function withTheme(body: (fixture: ReturnType<typeof setup>) => Promise<void>) {
	assert.equal(VERSION, "1.10.0", "the private Markdown cache seam is qualified only on Pi 1.10.0");
	const stateDir = mkdtempSync(join(tmpdir(), "pi1337-mouse-copy-"));
	const settings = {
		PI_1337_STATE_DIR: stateDir, PI_1337_DISABLE: undefined, PI_1337_THEME: "off", PI_1337_BG: "off",
		PI_1337_HEADER: "off", PI_1337_GIT_STATUS: "off", PI_1337_DYNAMIC_EFFECTS: "off", PI_1337_TITLE: "off",
	};
	const saved = Object.keys(settings).map(key => [key, process.env[key]] as const);
	const setEnv = (key: string, value: string | undefined) => {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	};
	try {
		for (const [key, value] of Object.entries(settings)) setEnv(key, value);
		const fixture = setup(stateDir);
		try { await body(fixture); }
		finally { await fixture.stop(); }
	} finally {
		for (const [key, value] of saved) setEnv(key, value);
		rmSync(stateDir, { recursive: true, force: true });
	}
}

function setup(cwd: string) {
	const terminal = new MemoryTerminal();
	const copies: string[] = [];
	const tui = new TuiAltScreen(terminal, false, undefined, {
		mouse: true, copyOnSelect: true,
		copySelection: async text => { copies.push(text); return true; },
	});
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
	const assistant = new AssistantMessageComponent(message, false, markdownTheme, "", 1, transformers);
	const document = new Container();
	document.addChild(assistant);
	const footerSlot = new Container();
	const transcript = new ScrollView(document, { follow: "end", primary: true });
	tui.setLayoutRoot(new VStack([{ component: transcript, basis: 0, grow: 1 }, { component: footerSlot }]));
	const footerData = { getGitBranch: () => null, getExtensionStatuses: () => new Map(), getAvailableProviderCount: () => 0, onBranchChange: () => () => {} };
	const theme = { name: "dark", appearance: "dark" } as ExtensionContext["ui"]["theme"];
	let footer: ReturnType<FooterFactory> | undefined;
	const ctx = {
		hasUI: true, mode: "tui", cwd, isIdle: () => true, getContextUsage: () => undefined,
		sessionManager: { getSessionName: () => undefined, getEntries: () => [] },
		ui: {
			theme, notify() {}, setEditorComponent() {}, setWorkingVisible() {}, setHiddenThinkingLabel() {},
			setFooter(factory: FooterFactory | undefined) {
				footer?.dispose?.();
				footerSlot.clear();
				footer = factory?.(tui, theme, footerData);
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
	return {
		screen,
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
		resize: (columns: number) => terminal.resize(columns),
		scrollTo(row: number) {
			transcript.scrollTo(row);
			const lines = screen();
			assert.equal(transcript.scrollTop, row);
			return lines;
		},
		replace(text: string) {
			assistant.updateContent({ ...message, content: [{ type: "text", text }] });
			return screen();
		},
		append(text: string) {
			document.addChild(new AssistantMessageComponent({ ...message, content: [{ type: "text", text }] }, false, markdownTheme, "", 1, transformers));
			return screen();
		},
		user(text: string) {
			initTheme("dark", false);
			document.clear();
			document.addChild(new UserMessageComponent(text, getMarkdownTheme(), 2, transformers));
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
		async drag(from: Point, to: Point, expected: string, automatic = true) {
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
				assert.ok(await tui.copyActiveSelectionToClipboard());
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

test("a partial tab copies just the selected spaces without dropping the card map", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		const lines = fixture.replace("```txt\nstart\n\tmiddle\nend\n```");
		const from = point(lines, "middle");
		await fixture.drag({ ...from, x: from.x - 2 }, point(lines, "end", "end"), "  middle\nend");
	});
});

// The standard suite simulates eviction deterministically. With --expose-gc,
// additionally prove that the real targets can die without breaking copy.
if (global.gc) test("real GC between paint and repeated drags", async () => {
	await withTheme(async fixture => {
		await fixture.activate();
		await fixture.collect();
		for (const gesture of gestures) await fixture.drag(...endpoints(fixture.screen(), gesture), gesture.expected);
	});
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
