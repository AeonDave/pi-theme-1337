import assert from "node:assert/strict";
import { test } from "node:test";
import { renderHeader } from "../src/header.ts";
import { stripAnsi, useTerminalMetrics, visibleWidth } from "../src/width.ts";
import { truncateToWidth as hostTruncateToWidth, visibleWidth as hostVisibleWidth } from "@earendil-works/pi-tui";

useTerminalMetrics({ visibleWidth: hostVisibleWidth, truncateToWidth: hostTruncateToWidth });

const plain = (_role: string, text: string) => text;

test("header shows the palette, workspace, and both real command hints", () => {
	const lines = renderHeader({
		width: 100,
		maxWidth: 80,
		minMargin: 2,
		palette: "1337-cyberpunk-2077-edgerunner",
		cwd: "C:/Users/me/src/pi-theme-1337",
		fg: plain,
	});
	assert.equal(lines.length, 2);
	assert.ok(lines[0].includes("1337 · EDGERUNNER · …/src/pi-theme-1337"), lines[0]);
	assert.ok(lines[1].includes("/theme-1337 · /settings"), lines[1]);
	assert.ok(visibleWidth(lines[0]) <= 100);
	assert.ok(visibleWidth(lines[1]) <= 100);
	assert.ok(lines[0].startsWith(" ".repeat(12)), "the capped header shares the editor's centered margin and inset");
});

test("semantic foreground roles distinguish the wordmark, palette, path, and hints", () => {
	const seen: string[] = [];
	const lines = renderHeader({
		width: 80,
		palette: "1337-neon",
		cwd: "/workspace/pi-theme-1337",
		fg(role, text) {
			seen.push(role);
			return `\u001b[31m${text}\u001b[39m`;
		},
	});
	assert.ok(seen.includes("accent"));
	assert.ok(seen.includes("muted"));
	assert.ok(seen.includes("dim"));
	assert.ok(seen.filter(role => role === "dim").length >= 2);
	for (const line of lines) assert.ok(visibleWidth(line) <= 80);
});

test("header uses uncapped geometry when the caller opts out of the cap", () => {
	const capped = renderHeader({ width: 150, maxWidth: 100, palette: "1337-ice", cwd: "/repo", fg: plain });
	const uncapped = renderHeader({ width: 150, maxWidth: Number.POSITIVE_INFINITY, palette: "1337-ice", cwd: "/repo", fg: plain });
	assert.ok(uncapped[0].startsWith(" ".repeat(4)), "uncapped content follows the editor's two-cell margin and inset");
	assert.ok(capped[0].startsWith(" ".repeat(27)), "capped content is centered at the 100-column cap");
});

test("hostile palette and path text cannot inject terminal controls or bidi overrides", () => {
	const lines = renderHeader({
		width: 100,
		palette: "1337-neon\u001b]52;c;payload\u0007\u202eRISK",
		cwd: "/work/\u001b[31mrepo\u001b[0m/\u202eevil\nnext",
		fg: plain,
	});
	const rendered = lines.join("\n");
	assert.ok(!rendered.includes("\u001b"));
	assert.ok(!rendered.includes("\u202e"));
	assert.ok(!rendered.includes("\nnext"));
	assert.ok(stripAnsi(rendered).includes("NEON"));
	for (const line of lines) assert.ok(visibleWidth(line) <= 100);
});

test("header gracefully drops details and never overflows across tiny and ordinary widths", () => {
	for (let width = 1; width <= 160; width++) {
		const lines = renderHeader({
			width,
			maxWidth: 100,
			minMargin: 2,
			palette: "1337-cyberpunk-2077-edgerunner",
			cwd: "/long/workspace/path/with/a/long-final-directory-name",
			fg: plain,
		});
		assert.ok(lines.length >= 1 && lines.length <= 2, `line count at width ${width}: ${lines.length}`);
		for (const line of lines) {
			assert.ok(visibleWidth(line) <= width, `line overflows width ${width}: ${line}`);
		}
	}
	assert.deepEqual(renderHeader({ width: 0, palette: "1337", cwd: "/repo", fg: plain }), []);
});
