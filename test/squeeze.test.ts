import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Container, CURSOR_MARKER, Spacer, truncateToWidth, visibleWidth, type EditorTheme, type TUI, type TuiMouseEvent } from "@earendil-works/pi-tui";
import type { ExtensionContext, KeybindingsManager } from "@earendil-works/pi-coding-agent";
// Test against the same dock and layout engine that InteractiveMode mounts in fullscreen.
import { createChatViewport } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/chat-viewport.js";
import { renderLayoutFrame } from "../node_modules/@earendil-works/pi-tui/dist/layout.js";
import { loadThemeFromPath } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { createDoomWind } from "../src/doom-fire.ts";
import { createDynamicEffect } from "../src/dynamic-effects.ts";
import { makeFramedEditorFactory } from "../src/editor.ts";
import { stripAnsi, useTerminalMetrics } from "../src/width.ts";

const identity = (text: string) => text;
const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), "truecolor");
const block = (name: string, count: number) => ({
	render: () => Array.from({ length: count }, (_, i) => `${name} ${i}`), invalidate() {},
});

function dock(openFlow?: () => void) {
	const terminal = { rows: 24, columns: 80 };
	// Pi mounts the same seven containers as TUI children and as viewport entries.
	// In particular, the editor itself is NOT the layout leaf: its parent is.
	const children = Array.from({ length: 7 }, () => new Container());
	const [document, pendingMessages, status, widgetsAbove, editorBox, widgetsBelow, footer] = children;
	const tui = { mode: "fullscreen", terminal, children, requestRender() {} } as unknown as TUI;
	const fire = createDynamicEffect("Doom fire", theme, 100, 2, createDoomWind(() => 0.6));
	for (let i = 0; i < 10; i++) fire.step("max");
	let enabled = true;
	const editor = makeFramedEditorFactory({
		ctx: { cwd: "/work", model: undefined, ui: { theme } } as unknown as ExtensionContext,
		getPersona: () => undefined, getSessionName: () => undefined, getContextUsage: () => undefined,
		getFlowStatus: () => openFlow ? "● Flow" : undefined, openFlow,
		getCost: () => "~$1.00", isWorking: () => true, spinnerFrame: () => "⠹",
		getEffectRows: (width, rows, available) => enabled ? fire.render(width, rows, 0, available()) : [],
		bindTui() {}, maxWidth: 100, minMargin: 2,
	})(tui, { borderColor: identity, selectList: { text: identity, selectedText: identity, description: identity, selectedDescription: identity, scrollIndicator: identity } } as unknown as EditorTheme,
		{ matches: () => false } as unknown as KeybindingsManager);
	editor.focused = true;
	editor.setText("hello");
	editorBox.addChild(editor);
	let transcriptReads = 0;
	const transcript = block("chat", 60).render();
	document.addChild({ render() { transcriptReads++; return transcript; }, invalidate() {} });
	const { root } = createChatViewport({ document, pendingMessages, status, widgetsAbove, editor: editorBox, widgetsBelow, footer, scrollbar: "hidden" });
	return {
		tui, terminal, editor, widgetsAbove, pendingMessages, status, widgetsBelow, footer,
		paint(on = true) {
			enabled = on;
			transcriptReads = 0;
			const frame = renderLayoutFrame(root, terminal.columns, terminal.rows, () => {});
			assert.equal(transcriptReads, 1, "never re-render the transcript to measure the dock");
			const lines = frame.lines.map(stripAnsi);
			assert.equal(lines.length, terminal.rows);
			for (const line of lines) assert.ok(visibleWidth(line) <= terminal.columns);
			const box = frame.root.children[1].children.find(child => child.component === editorBox)!;
			const click = (row: number, type: TuiMouseEvent["type"] = "click", x = 8) => editorBox.handleMouse({
				type, button: "left", x, y: row - box.rect.y, screenX: x, screenY: row,
				width: box.rect.width, height: box.rect.height, ctrl: false, alt: false, shift: false,
			});
			const effect = lines.filter(line => /[▄▀█]/.test(line) && !/[│╭╰]/.test(line));
			return { lines, raw: frame.lines, effect, click };
		},
	};
}

test("fullscreen: the 24-row / 23-widget regression preserves the status and loses only decoration", () => {
	const d = dock();
	d.widgetsAbove.addChild(new Spacer(1));
	d.widgetsAbove.addChild(block("Todos", 13));
	d.widgetsAbove.addChild(block("Agents", 9));
	const plain = d.paint(false);
	assert.ok(plain.lines.some(line => line.includes("~$1.00")));
	const active = d.paint();
	assert.ok(active.lines.some(line => line.includes("~$1.00")), "status before fire");
	assert.deepEqual(active.raw, plain.raw);
});

test("fullscreen: effects use only spare rows, including after resize, widget updates and focus loss", () => {
	useTerminalMetrics({ visibleWidth, truncateToWidth });
	try {
		const d = dock();
		for (const focused of [true, false]) {
			d.editor.focused = focused;
			for (const width of [40, 80, 160]) {
				d.terminal.columns = width;
				for (const rows of [11, 12, 15, 23, 24, 30, 40]) {
					d.terminal.rows = rows;
					for (const count of [0, 6, 14, 23, 40, rows - 5, rows - 6, rows - 7, rows - 9, 0]) {
						d.widgetsAbove.clear();
						d.widgetsAbove.addChild(block("Todos", count));
						const at = `height=${rows} width=${width} widgets=${count} focus=${focused}`;
						const plain = d.paint(false);
						const active = d.paint();
						const free = rows - 1 - count - 4; // transcript minimum and the complete frame
						const expected = Math.max(0, Math.min(5, Math.floor((rows - 9) / 3), free));
						assert.equal(active.effect.length, expected, at);
						const prompt = active.lines.filter(line => /│ ›/.test(line));
						assert.equal(prompt.length, 1, at);
						assert.ok(prompt[0].includes("hello"), at);
						assert.equal(active.raw.filter(line => line.includes(CURSOR_MARKER)).length, Number(focused), at);
						if (!expected) assert.deepEqual(active.raw, plain.raw, at);
						else {
							assert.deepEqual(active.raw.slice(-4), plain.raw.slice(-4), at);
							assert.deepEqual(active.lines.slice(-4 - expected, -4), active.effect, at);
							assert.ok(active.lines.at(-1)?.includes("╰") && active.lines.at(-2)?.includes("~$1.00"), at);
							if (count) assert.equal(active.lines.at(-5 - expected), `Todos ${count - 1}`, at);
						}
					}
				}
			}
		}
	} finally { useTerminalMetrics(); }
});

test("fullscreen: all dock siblings and wrapped input count, and mouse follows the reduced strip", () => {
	const d = dock();
	d.editor.setText("first\nsecond\nlast");
	d.pendingMessages.addChild(block("pending", 2));
	d.status.addChild(block("retry", 1));
	d.widgetsAbove.addChild(block("agent", 4));
	d.widgetsAbove.addChild(block("todo", 5));
	d.widgetsBelow.addChild(block("avatar", 2));
	d.footer.addChild(block("footer", 1));
	const active = d.paint();
	assert.equal(active.effect.length, 2); // 24 - 1 transcript - 15 siblings - 6 frame
	const top = active.lines.findIndex(line => line.includes("╭"));
	assert.equal(active.lines[top - 3], "todo 4");
	assert.deepEqual(active.lines.slice(top - 2, top), active.effect);
	const cursor = d.editor.getCursor();
	for (const type of ["press", "drag", "release"] as const) assert.equal(active.click(top - 1, type), undefined);
	assert.ok(active.click(top - 1)?.focus);
	assert.deepEqual(d.editor.getCursor(), cursor);
	assert.ok(active.click(top + 2)?.handled);
	assert.equal(d.editor.getCursor().line, 1);
	d.editor.setText("word ".repeat(75) + "last");
	const plain = d.paint(false);
	const crowded = d.paint();
	assert.deepEqual(crowded.raw, plain.raw, "the long draft and its cursor outrank the entire strip");
	assert.ok(crowded.raw.some(line => line.includes(CURSOR_MARKER) && stripAnsi(line).includes("last")));
	d.widgetsAbove.clear();
	assert.equal(d.paint().effect.length, 5, "space reclaimed without restarting the run");
});

test("Flow follows the actual dock and margins through resizing, effects and a multi-line draft", () => {
	let opens = 0;
	const d = dock(() => opens++);
	d.editor.setText("one\ntwo\nthree");
	d.widgetsAbove.addChild(block("Agents", 3));
	d.widgetsBelow.addChild(block("Avatar", 2));
	for (const width of [80, 160, 40]) {
		d.terminal.columns = width;
		for (const enabled of [true, false]) {
			const { lines, click } = d.paint(enabled);
			const y = lines.findIndex(line => line.includes("● Flow ↗"));
			assert.ok(y > 0);
			const x = visibleWidth(lines[y].split("● Flow")[0]) + 3;
			const before = d.editor.getCursor();
			const prior = opens;
			for (const type of ["press", "drag", "release"] as const) click(y, type, x);
			assert.equal(opens, prior);
			assert.ok(click(y, "click", x)?.handled);
			assert.equal(opens, prior + 1);
			assert.deepEqual(d.editor.getCursor(), before);
		}
	}
});

test("fullscreen: the menu, not the strip, owns its last row and the click on it", async () => {
	let opens = 0;
	const d = dock(() => opens++);
	d.widgetsAbove.addChild(new Spacer(1));
	d.widgetsAbove.addChild(block("Todos", 15));
	d.editor.setAutocompleteProvider({
		triggerCharacters: ["@"],
		async getSuggestions() {
			return { prefix: "@", items: [{ value: "@first", label: "FIRST" }, { value: "@last", label: "LAST" }] };
		},
		applyCompletion(_lines, cursorLine, _col, item) {
			return { lines: [item.value], cursorLine, cursorCol: item.value.length };
		},
	});
	d.editor.setText("@");
	d.editor.render(80);
	// Drive the pinned host's async menu, as in editor.test.ts.
	const host = d.editor as unknown as { forceFileAutocomplete(): void; autocompleteRequestTask: Promise<void> };
	host.forceFileAutocomplete();
	await host.autocompleteRequestTask;
	assert.ok(d.editor.isShowingAutocomplete());
	const plain = d.paint(false);
	const active = d.paint();
	assert.equal(active.effect.length, 2);
	assert.deepEqual(active.raw.slice(-5), plain.raw.slice(-5));
	assert.ok(active.lines.at(-1)?.includes("LAST"));
	const row = active.lines.findIndex(line => line.includes("● Flow ↗"));
	assert.equal(row, active.lines.length - 3);
	active.click(row, "click", active.lines[row].indexOf("Flow"));
	assert.equal(opens, 1);
	assert.ok(d.editor.isShowingAutocomplete());
	assert.ok(active.click(active.lines.length - 1)?.handled);
	assert.equal(d.editor.getText(), "@last");
});

test("regular mode never probes widgets; an unfamiliar fullscreen mount drops only the strip", () => {
	const d = dock();
	let calls = 0;
	d.widgetsAbove.addChild({ render() { calls++; return ["widget"]; }, invalidate() {} });
	Object.assign(d.tui, { mode: "regular" });
	assert.equal(d.editor.render(80).length, 9);
	assert.equal(calls, 0);
	Object.assign(d.tui, { mode: "fullscreen" });
	d.tui.children.unshift(new Container());
	const rows = d.editor.render(80);
	assert.equal(rows.length, 4);
	assert.match(stripAnsi(rows[1]), /hello/);
	assert.equal(calls, 0);
});
