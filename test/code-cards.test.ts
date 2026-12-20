import assert from "node:assert/strict";
import { test } from "node:test";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import { buildCodeCard, codeCardStyle } from "../src/code-cards.ts";
import type { CodeCardInput } from "../src/code-card-contract.ts";
import { stripAnsi } from "../src/width.ts";

const metrics = { sliceByColumn, visibleWidth, stripAnsi };
const red = (text: string) => `\x1b[31m${text}\x1b[39m`;
function card(body: string, options: Partial<CodeCardInput> = {}) {
	return buildCodeCard({ body, highlight: () => body.split("\n"), width: 16, paddingX: 2, border: red, label: red, metrics, ...options });
}

test("rounded frame, full-width margins and exact source rows", () => {
	const body = "abc\n\nx";
	const result = card(body, { language: "python" });
	assert.ok(result);
	assert.deepEqual(result.lines.map(stripAnsi), [
		"  ╭─ python ─╮  ",
		"  │ abc      │  ",
		"  │          │  ",
		"  │ x        │  ",
		"  ╰──────────╯  ",
	]);
	assert.ok(result.lines[0].startsWith("  \x1b[31m"));
	assert.ok(result.lines.every(line => visibleWidth(line) === 16));
	assert.deepEqual(result.layout, { body, left: 4, rows: [
		{ start: 0, end: 3 }, { start: 4, end: 4 }, { start: 5, end: 6 },
	] });
});

test("hard-wrap preserves Python three-space and nested indentation and trailing spaces", () => {
	// The input is already normalized by Pi (a tab became exactly three spaces).
	const body = "if x:\n   if y:\n      print(x)  ";
	const result = card(body, { language: "python extra" });
	assert.ok(result);
	assert.deepEqual(result.lines.map(stripAnsi).slice(1, -1), [
		"  │ if x:    │  ", "  │    if y: │  ",
		"  │       pr │  ", "  │ int(x)   │  ",
	]);
	assert.deepEqual(result.layout.rows.map(row => body.slice(row.start, row.end)), ["if x:", "   if y:", "      pr", "int(x)  "]);
});

test("literal box characters and backticks remain source, never parsed as chrome", () => {
	const body = "```│╭─╮\n│ code │";
	const result = card(body);
	assert.ok(result);
	assert.ok(stripAnsi(result.lines[0]).includes("╭─ code "));
	assert.deepEqual(result.layout.rows.map(r => body.slice(r.start, r.end)), body.split("\n"));
});

test("ANSI highlighting, wide and combining graphemes retain UTF-16 offsets", () => {
	const body = "ab界e\u0301🙂z";
	const result = card(body, { width: 12, paddingX: 0, highlight: () => [red(body)] });
	assert.ok(result);
	assert.deepEqual(result.layout.rows.map(r => body.slice(r.start, r.end)), ["ab界e\u0301🙂z"]);
	assert.equal(visibleWidth(result.lines[1]), 12);
	assert.equal(stripAnsi(result.lines[1]), "│ ab界e\u0301🙂z │");
	const wrapped = card(body, { width: 10, paddingX: 0, highlight: () => [red(body)] });
	assert.ok(wrapped);
	assert.deepEqual(wrapped.layout.rows.map(r => body.slice(r.start, r.end)), ["ab界e\u0301", "🙂z"]);
	assert.ok(wrapped.lines.every(line => visibleWidth(line) === 10));
});

test("blank final line and hard wraps have independent offsets", () => {
	const body = "abcdefghij\n";
	const result = card(body, { width: 8, paddingX: 0 });
	assert.ok(result);
	assert.equal(result.layout.left, 2);
	assert.deepEqual(result.layout.rows.map(r => [r.start, r.end]), [[0, 4], [4, 8], [8, 10], [11, 11]]);
	assert.equal(result.lines.length, result.layout.rows.length + 2);
	assert.equal(result.lines.map(stripAnsi)[0], "╭──────╮", "omit a caption rather than clipping it to 'co'");
	assert.equal(stripAnsi(card("x", { language: "python", width: 8, paddingX: 0 })!.lines[0]), "╭─ py ─╮");
	assert.equal(stripAnsi(card("x", { language: "typescript", width: 8, paddingX: 0 })!.lines[0]), "╭─ ts ─╮");
	assert.equal(stripAnsi(card("x", { language: "unrecognizedlongname", width: 8, paddingX: 0 })!.lines[0]), "╭──────╮");
});

test("language captions use the live accent and rounded dim rails without recoloring source text", () => {
	let accent = 33;
	const style = codeCardStyle({
		fg: (role, text) => `\x1b[${role === "accent" ? accent : 90}m${text}\x1b[39m`,
		bold: text => `\x1b[1m${text}\x1b[22m`,
	});
	for (accent of [33, 36]) {
		const result = card("echo ok", { language: "bash", ...style });
		assert.ok(result);
		assert.ok(result.lines[0].includes(`\x1b[1m\x1b[${accent}mbash\x1b[39m\x1b[22m`));
		assert.ok(result.lines[1].includes("\x1b[90m│ \x1b[39mecho ok"));
		assert.ok(result.lines[2].includes("\x1b[90m╰"));
	}
});

test("invalid dimensions, unsafe controls and inconsistent highlights fall back", () => {
	assert.equal(card("x", { width: 11, paddingX: 2 }), undefined);
	assert.equal(card("x", { width: NaN }), undefined);
	assert.equal(card("x", { paddingX: -1 }), undefined);
	assert.equal(card("a\tb"), undefined);
	assert.equal(card("a\rb"), undefined);
	assert.equal(card("a\u202eb"), undefined);
	assert.equal(card("x", { language: "js\x1b[2J" }), undefined);
	assert.equal(card("x", { language: "js\u202e" }), undefined);
	assert.equal(card("x", { highlight: () => ["y"] }), undefined);
	assert.equal(card("x", { highlight: () => ["\x1b[2Jx"] }), undefined);
	assert.equal(card("x\ny", { highlight: () => ["x"] }), undefined);
});

test("short rows keep complete highlighting without a slice; the caption has its own theme role", () => {
	let slices = 0;
	const result = card("one\n二\n", {
		language: "py", highlight: () => ["one", "二", ""].map(red),
		label: value => `\x1b[36m${value}\x1b[39m`,
		metrics: { ...metrics, sliceByColumn(...args) { slices++; return sliceByColumn(...args); } },
	});
	assert.ok(result);
	assert.equal(slices, 0);
	assert.ok(result.lines[0].includes("\x1b[36mpython\x1b[39m"));
	assert.ok(result.lines[1].includes(red("one")));
	assert.ok(result.lines.every(line => visibleWidth(line) === 16));
});

test("unsafe or non-progressing slices and width overflow fall back", () => {
	const wrapped = "abcdefghijk";
	assert.equal(card(wrapped, { metrics: { ...metrics, sliceByColumn: () => "" } }), undefined);
	assert.equal(card(wrapped, { metrics: { ...metrics, sliceByColumn: () => "\x1b[2Jabc" } }), undefined);
	assert.equal(card("abc", { label: text => "\x1b[2J" + text }), undefined);
	assert.equal(card("abc", { border: text => text + "x" }), undefined);
	assert.equal(card("abc", { metrics: { ...metrics, visibleWidth: () => 1_000_001 } }), undefined);
});

test("bounded rescanning and output reject oversized blocks", () => {
	assert.equal(card("x".repeat(5000), { width: 8, paddingX: 0 }), undefined);
	assert.equal(card("x\n".repeat(100_000), { width: 100, paddingX: 0 }), undefined);
});
