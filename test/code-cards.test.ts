import assert from "node:assert/strict";
import { test } from "node:test";
import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { buildCodeCard } from "../src/code-cards.ts";
import type { CodeCardInput } from "../src/code-card-contract.ts";
import { stripAnsi } from "../src/width.ts";

const metrics = { sliceByColumn, truncateToWidth, visibleWidth, stripAnsi };
const red = (text: string) => `\x1b[31m${text}\x1b[39m`;
function card(body: string, options: Partial<CodeCardInput> = {}) {
	return buildCodeCard({ body, highlighted: body.split("\n"), width: 16, paddingX: 2, border: red, metrics, ...options });
}

test("recovered rounded look, full-width margins and exact source rows", () => {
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
	assert.deepEqual(result.layout, { version: 1, width: 16, paddingX: 2, body, rows: [
		{ line: 1, start: 0, end: 3, left: 4 },
		{ line: 2, start: 4, end: 4, left: 4 },
		{ line: 3, start: 5, end: 6, left: 4 },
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
	assert.ok(stripAnsi(result.lines[0]).includes("codice"));
	assert.deepEqual(result.layout.rows.map(r => body.slice(r.start, r.end)), body.split("\n"));
});

test("ANSI highlighting, wide and combining graphemes retain UTF-16 offsets", () => {
	const body = "ab界e\u0301🙂z";
	const result = card(body, { width: 12, paddingX: 0, highlighted: [red(body)] });
	assert.ok(result);
	assert.deepEqual(result.layout.rows.map(r => body.slice(r.start, r.end)), ["ab界e\u0301🙂z"]);
	assert.equal(visibleWidth(result.lines[1]), 12);
	assert.equal(stripAnsi(result.lines[1]), "│ ab界e\u0301🙂z │");
	const wrapped = card(body, { width: 10, paddingX: 0, highlighted: [red(body)] });
	assert.ok(wrapped);
	assert.deepEqual(wrapped.layout.rows.map(r => body.slice(r.start, r.end)), ["ab界e\u0301", "🙂z"]);
	assert.ok(wrapped.lines.every(line => visibleWidth(line) === 10));
});

test("blank final line and hard wraps have independent offsets", () => {
	const body = "abcdefghij\n";
	const result = card(body, { width: 8, paddingX: 0 });
	assert.ok(result);
	assert.deepEqual(result.layout.rows.map(r => [r.line, r.start, r.end, r.left]), [
		[1, 0, 4, 2], [2, 4, 8, 2], [3, 8, 10, 2], [4, 11, 11, 2],
	]);
	assert.equal(result.lines.map(stripAnsi)[0], "╭─ co ─╮");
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
	assert.equal(card("x", { highlighted: ["y"] }), undefined);
	assert.equal(card("x", { highlighted: ["\x1b[2Jx"] }), undefined);
	assert.equal(card("x\ny", { highlighted: ["x"] }), undefined);
});

test("unsafe or non-progressing slices and width overflow fall back", () => {
	assert.equal(card("abc", { metrics: { ...metrics, sliceByColumn: () => "" } }), undefined);
	assert.equal(card("abc", { metrics: { ...metrics, sliceByColumn: () => "\x1b[2Jabc" } }), undefined);
	assert.equal(card("abc", { border: text => text + "x" }), undefined);
	assert.equal(card("abc", { metrics: { ...metrics, visibleWidth: () => 1_000_001 } }), undefined);
});

test("bounded rescanning and output reject oversized blocks", () => {
	assert.equal(card("x".repeat(5000), { width: 8, paddingX: 0 }), undefined);
	assert.equal(card("x\n".repeat(100_000), { width: 100, paddingX: 0 }), undefined);
});
