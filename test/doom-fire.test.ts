import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { loadThemeFromPath } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { createDoomFire } from "../src/doom-fire.ts";
import { stripAnsi } from "../src/width.ts";

const plain = { style: (text: string) => text };

test("effort grows from one to five rows; unknown, minimal and off carry no fire", () => {
	const fire = createDoomFire(plain, 100, 2);
	assert.deepEqual(fire.render(120, 32), []);
	for (const [i, level] of ["low", "medium", "high", "xhigh", "max"].entries()) {
		fire.step(level);
		fire.step(level);
		const lines = fire.render(120, 32);
		assert.equal(lines.length, i + 1);
		assert.match(lines.at(-1)!, /^ {10}[▄▀█]{100}$/);
	}
	assert.deepEqual(fire.render(15, 32), []);
	assert.deepEqual(fire.render(100, 10), []);
	assert.equal(fire.render(100, 16).length, 2);
	assert.equal(fire.render(100, 24).length, 5);
	for (const level of [undefined, "off", "minimal", "MAX", "constructor"]) {
		const cold = createDoomFire(plain, 100, 2);
		cold.step(level);
		assert.deepEqual(cold.render(120, 32), []);
	}
});

test("each tick moves half a row toward the latest target, even on a mid-ramp reversal", () => {
	const fire = createDoomFire(plain, 100, 2);
	const step = (level: string) => {
		fire.step(level);
		return fire.render(100, 40).length;
	};
	assert.deepEqual(Array.from({ length: 7 }, () => step("max")), [1, 1, 2, 2, 3, 3, 4]);
	fire.invalidate();
	assert.equal(fire.render(100, 40).length, 4);
	assert.deepEqual([step("low"), step("low"), step("low")], [3, 3, 2]);
	assert.deepEqual([step("high"), step("high"), step("high")], [3, 3, 3]);
	assert.deepEqual(Array.from({ length: 7 }, () => step("off")), [3, 2, 2, 1, 1, 0, 0]);
});

test("heat rises with the tick, not repeated renders; invalidation and skipped paints are deterministic", () => {
	let paints = 0;
	const fire = createDoomFire({ style(text) { paints++; return text; } }, 100, 2);
	for (let i = 0; i < 10; i++) fire.step("max");
	const first = fire.render(100, 40);
	const snapshot = [...first];
	assert.ok(paints > 0);
	paints = 0;
	assert.equal(fire.render(100, 40), first);
	assert.equal(paints, 0);
	fire.step("max");
	assert.notDeepEqual(fire.render(100, 40), first);
	assert.deepEqual(first, snapshot);
	const later = fire.render(100, 40);
	fire.invalidate();
	assert.deepEqual(fire.render(100, 40), later);
	const fresh = createDoomFire(plain, 100, 2);
	for (let tick = 0; tick < 60; tick++) {
		fresh.step("max");
		if (tick >= 11) {
			fire.step("max");
			fire.render(100, 40);
		}
	}
	assert.deepEqual(fire.render(100, 40), fresh.render(100, 40));
});

test("wind bends rising heat in both directions, keeps the source centered and caps large counts", () => {
	const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), "truecolor");
	const frames = (count: number) => {
		const fire = createDoomFire(theme, 100, 2);
		const samples: string[][] = [];
		for (let tick = 1; tick <= 40; tick++) {
			fire.step("max", count);
			if (tick === 14 || tick === 38) {
				const rows = fire.render(104, 40);
				assert.equal(rows.length, 5);
				assert.ok(rows.every(row => visibleWidth(row) === 102));
				fire.invalidate();
				assert.deepEqual(fire.render(104, 40), rows, "rebuilding the same gust preserves its direction");
				samples.push(rows.map(stripAnsi));
			}
		}
		return samples;
	};
	const calm = frames(0);
	const strong = frames(6);
	assert.notDeepEqual(frames(1), calm);
	assert.notDeepEqual(frames(1), strong);
	assert.deepEqual(frames(39996), strong);
	assert.match(strong[0][3].slice(2), /^ /, "rightward wind leaves the left edge cool");
	assert.match(strong[1][3], / $/, "leftward wind leaves the right edge cool");
	for (const rows of strong) assert.match(rows.at(-1)!, /^ {2}[▄▀█]{100}$/);
});

for (const mode of ["truecolor", "256color"] as const) {
	test(`Doom fire: Pi ${mode} has transparent tips, no raw controls and bounded, centered rows`, () => {
		const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), mode);
		const fire = createDoomFire(theme, Infinity, 2);
		for (let tick = 0; tick < 9; tick++) fire.step("max");
		for (const width of [28, 41, 79, 120, 241, 400]) {
			for (let tick = 0; tick < 12; tick++) {
				fire.step("max");
				const lines = fire.render(width, 32);
				assert.equal(lines.length, 5);
				const bottom = lines.at(-1)!;
				assert.match(bottom, mode === "256color" ? /\x1b\[38;5;/ : /\x1b\[38;2;/);
				const span = Math.min(240, width - 4);
				assert.ok(stripAnsi(lines[0]).slice(-span).includes(" "), "gaps between flames");
				for (const line of lines) {
					assert.match(line.replace(/\x1b\[[0-9;]*m/g, ""), /^[ ▄▀█]+$/);
					assert.ok(visibleWidth(line) <= width);
				}
				const pixels = stripAnsi(bottom).trim();
				assert.equal(pixels.length, span);
				assert.equal(visibleWidth(bottom), Math.floor((width - pixels.length) / 2) + pixels.length);
			}
		}
	});
}
