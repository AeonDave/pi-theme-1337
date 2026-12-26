import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { initTheme, type ExtensionAPI, type ExtensionContext, type ExecResult } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import pi1337 from "../src/index.ts";

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;
type Mounted = Component & { dispose?(): void; setText?(text: string): void; getText?(): string; getExpandedText?(): string };
const clean: ExecResult = { stdout: "", stderr: "", code: 0, killed: false, truncated: false };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

async function fixture(t: TestContext, mode = "tui", extra = {}) {
	await initTheme("dark");
	const dir = mkdtempSync(join(tmpdir(), "pi1337-chrome-"));
	writeFileSync(join(dir, "config.json"), JSON.stringify({ theme: "off", background: "off", title: false, summary: false, quota: false, draftTokens: true, ...extra }));
	const saved = new Map(Object.entries(process.env).filter(([key]) => key.startsWith("PI_1337_")));
	for (const key of saved.keys()) delete process.env[key];
	process.env.PI_1337_STATE_DIR = dir;
	const handlers = new Map<string, Handler>();
	let toggle!: () => unknown;
	let copy!: () => Promise<void>;
	const clipboard: string[] = [];
	let clipboardBroken = false;
	const notices: [string, string | undefined][] = [];
	let header: Mounted | undefined;
	let footer: Mounted | undefined;
	let editor: Mounted | undefined;
	let factory: unknown;
	let branchChange!: () => void;
	let probes = 0;
	let renderRequests = 0;
	let execute: ExtensionAPI["exec"] = async () => ({ ...clean, stdout: "M  staged\0 M modified\0?? other\0" });
	const identity = (text: string) => text;
	const theme = { name: "1337-poison", fg: (_role: string, text: string) => text };
	const tui = { terminal: { rows: 40, columns: 140, write() {} }, invalidate() {}, requestRender() { renderRequests++; } };
	const editorTheme = { borderColor: identity, selectList: { text: identity, selectedText: identity, description: identity, selectedDescription: identity, scrollIndicator: identity } };
	const footerData = { getExtensionStatuses: () => new Map(), getGitBranch: () => "main", onBranchChange(callback: () => void) { branchChange = callback; return () => { branchChange = () => {}; }; } };
	const ui = {
		theme, setTheme: () => ({ success: true }), setWorkingVisible() {}, setHiddenThinkingLabel() {}, setWidget() {}, notify(message: string, level?: string) { notices.push([message, level]); },
		setHeader(create?: (...args: unknown[]) => Mounted) { header?.dispose?.(); header = create?.(tui, theme); },
		setFooter(create?: (...args: unknown[]) => Mounted) { footer = create?.(tui, theme, footerData); },
		setEditorComponent(create?: (...args: unknown[]) => Mounted) { factory = create; editor = create?.(tui, editorTheme, { matches: () => false }); },
		getEditorComponent: () => factory,
		getEditorText: () => editor?.getExpandedText?.() ?? editor?.getText?.() ?? "",
	};
	const ctx = { hasUI: mode === "tui" || mode === "rpc", mode, cwd: dir, ui,
		model: { provider: "test", id: "model", reasoning: false }, isIdle: () => true,
		sessionManager: { getSessionName: () => undefined, getEntries: () => [], getLeafId: () => null, buildContextEntries: () => [] },
		getContextUsage: () => undefined,
	} as unknown as ExtensionContext;
	t.after(async () => {
		await handlers.get("session_shutdown")?.({}, ctx);
		for (const key of Object.keys(process.env).filter(key => key.startsWith("PI_1337_"))) delete process.env[key];
		for (const [key, value] of saved) process.env[key] = value;
		rmSync(dir, { recursive: true, force: true });
	});
	pi1337({
		on: (name: string, handler: Handler) => handlers.set(name, handler),
		registerCommand: (_name: string, command: { handler(args: string, ctx: ExtensionContext): unknown }) => { toggle = () => command.handler("", ctx); },
		registerShortcut: (key: string, shortcut: { handler(ctx: ExtensionContext): Promise<void> }) => {
			if (key === "alt+c") copy = () => shortcut.handler(ctx);
		},
		registerToolRenderer() {}, registerEntryRenderer() {}, appendEntry() {},
		exec: (...args: Parameters<ExtensionAPI["exec"]>) => { probes++; return execute(...args); },
	} as unknown as ExtensionAPI, async text => {
		if (clipboardBroken) throw new Error("no clipboard");
		clipboard.push(text);
	});
	await handlers.get("session_start")?.({}, ctx);
	await flush();
	return {
		get probes() { return probes; }, get renderRequests() { return renderRequests; },
		header: () => header?.render(140).join("\n"),
		paint: () => { footer?.render(140); return editor?.render(140).join("\n"); },
		text: (value: string) => editor?.setText?.(value),
		copy, clipboard, breakClipboard() { clipboardBroken = true; }, notices, editor: () => editor,
		replaceEditor: (text: string) => ui.setEditorComponent(() => ({ getText: () => text, render: () => [], invalidate() {} })),
		toggle, branch: () => branchChange(),
		emit: async (name: string, event = {}) => { await handlers.get(name)?.(event, ctx); await flush(); },
		executor: (fn: ExtensionAPI["exec"]) => { execute = fn; },
	};
}

test("Alt+C copies exactly the unsent input, independent of wrapping, centering and scroll position", async t => {
	const f = await fixture(t);
	const draft = "  offscreen start\n" + "earlier\n".repeat(16) + "\n    literal │ ›  \n" + "città 界🙂 ".repeat(18) + "end  \n";
	f.text(draft);
	const editor = f.editor()!;
	for (const width of [150, 44]) {
		const painted = editor.render(width);
		assert.ok(painted.some(row => row.includes("╭")) && painted.some(row => row.includes("│")));
		assert.ok(!painted.some(row => row.includes("offscreen start")));
		assert.ok(painted.filter(row => row.includes("città")).length > 1, "the long line must actually wrap");
		await f.copy();
		assert.equal(editor.getText!(), draft, "copy must not edit or submit the draft");
	}
	assert.deepEqual(f.clipboard, [draft, draft]);
});

test("Alt+C says when the clipboard refuses the draft", async t => {
	const f = await fixture(t);
	f.text("draft");
	f.breakClipboard();
	await f.copy();
	assert.deepEqual(f.notices.at(-1), ["pi-theme-1337: could not copy the input", "warning"]);
	assert.equal(f.editor()!.getText!(), "draft");
});

test("Alt+C expands a real bracketed paste and follows the current editor until disabled", async t => {
	const f = await fixture(t);
	const pasted = Array.from({ length: 12 }, (_, i) => `riga ${i} — città`).join("\n");
	f.text("intro\n");
	f.editor()!.handleInput!(`\x1b[200~${pasted}\x1b[201~`);
	assert.match(f.editor()!.getText!(), /\[paste #1 /, "Pi folded this paste in the visible editor");
	await f.copy();
	assert.deepEqual(f.clipboard, [`intro\n${pasted}`]);
	f.replaceEditor("current draft");
	f.paint();
	await flush();
	await f.copy();
	assert.deepEqual(f.clipboard, [`intro\n${pasted}`, "current draft"]);
	await f.toggle();
	await f.copy();
	assert.equal(f.clipboard.length, 2, "toggle-off leaves the clipboard untouched");
});

test("live chrome wires header, Git and optional draft without render I/O", async t => {
	t.mock.method(Date, "now", () => 1_700_000_000_000); // deterministic cache TTL, even on a stalled CI worker
	const f = await fixture(t);
	assert.match(f.header()!, /1337.*POISON/);
	assert.match(f.paint()!, /main/);
	assert.equal(f.probes, 1);
	for (let i = 0; i < 10; i++) f.paint();
	assert.equal(f.probes, 1, "redraws only read cached Git data");
	f.text("a".repeat(1600));
	assert.match(f.paint()!, /~\d+(?:\.\d+)?k? tok/);
	f.text("");
	await f.emit("tool_execution_end", { toolCallId: "a", toolName: "read" });
	assert.equal(f.probes, 1);
	await f.emit("tool_execution_end", { toolCallId: "b", toolName: "edit" });
	await f.emit("agent_settled", { aborted: false });
	assert.equal(f.probes, 2);
	f.branch(); await flush();
	assert.equal(f.probes, 3);
	await f.toggle();
	assert.equal(f.header(), undefined);
	await f.emit("tool_execution_end", { toolCallId: "c", toolName: "bash" });
	assert.equal(f.probes, 3, "disabled chrome never probes Git");
});

test("shutdown aborts an active Git probe without a late repaint", async t => {
	const f = await fixture(t);
	let finish!: (value: ExecResult) => void;
	let signal: AbortSignal | undefined;
	f.executor(async (_cmd, _args, options) => {
		signal = options?.signal;
		return new Promise(resolve => { finish = resolve; });
	});
	f.branch();
	await Promise.resolve(); // the asynchronous probe has actually started
	await f.emit("session_shutdown");
	assert.equal(signal?.aborted, true);
	const before = f.renderRequests;
	finish(clean); await flush();
	assert.equal(f.renderRequests, before);
});

for (const mode of ["rpc", "json", "print"]) {
	test(`${mode} never mounts a header or probes Git`, async t => {
		const f = await fixture(t, mode);
		assert.equal(f.header(), undefined);
		assert.equal(f.probes, 0);
	});
}

test("header and Git opt-outs leave both host slots untouched", async t => {
	const f = await fixture(t, "tui", { header: false, gitStatus: false, draftTokens: false, statusStyle: "classic" });
	assert.equal(f.header(), undefined);
	assert.equal(f.probes, 0);
	f.text("a".repeat(1600));
	assert.doesNotMatch(f.paint()!, /~\d+(?:\.\d+)?k? tok/);
});
