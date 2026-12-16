import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { backgroundAnsi, parseColor, visibleWidth } from "@earendil-works/pi-tui";
import { loadThemeFromPath } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { createDoomFire, createDoomWind } from "../src/doom-fire.ts";
import { stripAnsi } from "../src/width.ts";

const plain = { style: (text: string) => text };
const right = () => 0.9;

test("effort grows from one to five rows; unknown, minimal and off carry no fire", () => {
	const fire = createDoomFire(plain, 100, 2, createDoomWind(right));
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
		const cold = createDoomFire(plain, 100, 2, createDoomWind(right));
		cold.step(level);
		assert.deepEqual(cold.render(120, 32), []);
	}
});

test("each tick moves half a row toward the latest target, even on a mid-ramp reversal", () => {
	const fire = createDoomFire(plain, 100, 2, createDoomWind(right));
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
	const fire = createDoomFire({ style(text) { paints++; return text; } }, 100, 2, createDoomWind(right));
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
	const fresh = createDoomFire(plain, 100, 2, createDoomWind(right));
	for (let tick = 0; tick < 60; tick++) {
		fresh.step("max");
		if (tick >= 11) {
			fire.step("max");
			fire.render(100, 40);
		}
	}
	assert.deepEqual(fire.render(100, 40), fresh.render(100, 40));
});

test("cooling dims the existing heat to embers without changing its wind or reheating", () => {
	for (const effort of ["low", "medium", "high", "xhigh", "max"]) {
		const fire = createDoomFire(plain, 100, 2, createDoomWind(right));
		for (let i = 0; i < 17; i++) fire.step(effort, 3);
		const hot = fire.render(104, 40);
		const snapshot = [...hot];
		assert.equal(fire.render(104, 40, 0), hot);
		let rows = hot.length;
		for (let ms = 40; ms <= 480; ms += 40) {
			const frame = fire.render(104, 40, ms);
			assert.ok(frame.length <= rows && frame.every(row => visibleWidth(row) === 102));
			assert.equal(fire.render(104, 40, ms), frame);
			rows = frame.length;
			fire.invalidate();
			assert.deepEqual(fire.render(104, 40, ms), frame, "repainting cannot revive a cooled flame");
		}
		assert.equal(rows, 0);
		assert.deepEqual(hot, snapshot);
	}
});

test("only a zero-to-positive transition picks a side, even over hours of changing work", () => {
	const choices = [0.8, 0.1, 0.1];
	let draws = 0;
	const wind = createDoomWind(() => choices[draws++]);
	for (let i = 0; i < 50; i++) assert.ok(wind(0).every(x => x === 0));
	assert.equal(draws, 0);
	const counts = [1, 3, 10, 7, 2, 1];
	// Two simulated hours at 100 ms/tick. No time-based reset or reversal.
	let changes = 0;
	let previous = 0;
	for (let tick = 0; tick < 72_000; tick++) {
		const offsets = wind(counts[Math.floor(tick / 12000)]);
		assert.equal(offsets[0], 0);
		assert.ok(offsets.slice(1).every(x => x > 0), `lost the right lean on tick ${tick}`);
		const tip = offsets.at(-1)!;
		if (previous !== tip) changes++;
		previous = tip;
	}
	assert.ok(changes > 10_000, "the wave keeps moving");
	assert.equal(draws, 1);
	wind(0);
	assert.ok(wind(2).at(-1)! < 0, "new work during easing immediately gets a fresh choice");
	assert.equal(draws, 2);
	wind(0);
	assert.ok(wind(1).at(-1)! < 0, "the next choice can be the same side");
	assert.equal(draws, 3);
});

test("clearing the last task eases the flame back upright", () => {
	let draws = 0;
	const wind = createDoomWind(() => ++draws === 1 ? 0.9 : 0.1);
	for (let i = 0; i < 10; i++) wind(3);
	const tip = (count: number) => wind(count).at(-1)!;
	const easing = Array.from({ length: 4 }, () => tip(0));
	assert.ok(easing[0] > easing[1] && easing[1] > easing[2] && easing[2] > 0);
	assert.equal(easing[3], 0);
	for (let i = 0; i < 100; i++) assert.ok(wind(0).every(x => x === 0));
	assert.equal(draws, 1);
	assert.ok(tip(1) < 0);
	assert.equal(draws, 2);
});

test("the flag speeds up and slows down as the count changes without re-rolling", () => {
	const flutter = (tasks: number) => {
		const wind = createDoomWind(right);
		const offsets = Array.from({ length: 20 }, (_, i) => wind(i < 4 ? 1 : tasks).at(-1)!);
		assert.ok(offsets.every(x => x >= 0));
		return offsets;
	};
	const peaks = (samples: number[]) => {
		const clean = samples.filter((v, i) => v !== samples[i - 1]);
		return clean.filter((v, i) => v > clean[i - 1] && v > clean[i + 1]).length;
	};
	const slow = flutter(1);
	const fast = flutter(6);
	assert.ok(peaks(fast) > peaks(slow), "more waves over the same number of spinner ticks");
	assert.deepEqual(slow.slice(0, 4), fast.slice(0, 4));
	const wind = createDoomWind(right);
	const rates = [1, 3, 6, 10, 3, 1].map(tasks => peaks(Array.from({ length: 200 }, () => wind(tasks).at(-1)!)));
	assert.ok(rates[0] < rates[1] && rates[1] < rates[2] && rates[2] < rates[3], rates.join(", "));
	assert.ok(rates[3] > rates[4] && rates[4] > rates[5], rates.join(", "));
});

test("wind keeps its side and geometry at all counts and on resize", () => {
	const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), "truecolor");
	const frames = (count: number, choice: number) => {
		let draws = 0;
		const fire = createDoomFire(theme, 100, 2, createDoomWind(() => { draws++; return choice; }));
		const samples: string[][] = [];
		for (let tick = 1; tick <= 20; tick++) {
			fire.step("max", count);
			if (tick >= 10) {
				const rows = fire.render(104, 40);
				assert.equal(rows.length, 5);
				assert.ok(rows.every(row => visibleWidth(row) === 102));
				fire.invalidate();
				fire.render(60, 40);
				assert.deepEqual(fire.render(104, 40), rows, "rebuilding the same frame preserves its direction");
				samples.push(rows.map(stripAnsi));
			}
		}
		assert.equal(draws, count ? 1 : 0);
		return samples;
	};
	const calm = frames(0, 0.9);
	const strong = frames(6, 0.9);
	const left = frames(6, 0.1);
	assert.notDeepEqual(frames(1, 0.9), calm);
	assert.notDeepEqual(frames(1, 0.9), strong);
	const busy = frames(39996, 0.9);
	assert.notDeepEqual(busy, strong, "counts above six still change the ripple speed");
	assert.ok(strong.some(rows => rows[3].slice(2).startsWith(" ")), "rightward wind leaves the left edge cool");
	assert.ok(left.some(rows => rows[3].endsWith(" ")), "leftward wind leaves the right edge cool");
	for (const rows of [...strong, ...left]) assert.match(rows.at(-1)!, /^ {2}[▄▀█]{100}$/);
});

for (const mode of ["truecolor", "256color"] as const) {
	test(`Doom fire: Pi ${mode} paints gaps and both exposed half-blocks with the tint`, () => {
		const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), mode);
		const tint = parseColor("#11130f");
		const fire = createDoomFire(theme, 100, 2, createDoomWind(right), tint);
		const bare = createDoomFire(theme, 100, 2, createDoomWind(right));
		const bg = backgroundAnsi(tint, mode);
		const missing = new Set([" ", "▀", "▄"]);
		for (let tick = 0; tick < 16; tick++) {
			fire.step("max", 6);
			bare.step("max", 6);
			const original = bare.render(104, 40);
			for (const [i, line] of fire.render(104, 40).entries()) {
				assert.equal(stripAnsi(line), stripAnsi(original[i]), "the tint does not affect heat or margins");
				assert.ok(line.startsWith("  \x1b["), "left margin stays unpainted");
				for (const glyph of missing) if (line.includes(bg + glyph)) missing.delete(glyph);
				// Cells where both halves burn keep their two original colors.
				for (const run of original[i].matchAll(/\x1b\[48;[0-9;]+m▄+/g)) assert.ok(line.includes(run[0]));
			}
		}
		assert.deepEqual([...missing], [], "tint covers spaces and each exposed half-block");
	});

	test(`Doom fire: Pi ${mode} has transparent tips, no raw controls and bounded, centered rows`, () => {
		const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/1337-doom.json"), mode);
		const fire = createDoomFire(theme, Infinity, 2, createDoomWind(right));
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
