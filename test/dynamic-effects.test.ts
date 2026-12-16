import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { backgroundAnsi, parseColor, visibleWidth } from "@earendil-works/pi-tui";
import { loadThemeFromPath } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";
import { createDynamicEffect, effectForTheme } from "../src/dynamic-effects.ts";
import { createDoomWind } from "../src/doom-fire.ts";
import { BUNDLED_THEMES } from "../src/config.ts";
import { stripAnsi, useTerminalMetrics } from "../src/width.ts";

const impulseThemes = ["1337-fallout", "1337-cyberpunk-2077", "1337-cyberpunk-2077-edgerunner"];
const themes = BUNDLED_THEMES.filter(name => name !== "1337-doom");
const tint = parseColor("#111608");
function strip(name: string, mode: "truecolor" | "256color" = "truecolor") {
	const theme = loadThemeFromPath(join(import.meta.dirname, "../themes/" + name + ".json"), mode);
	return createDynamicEffect(effectForTheme(name)!, theme, Infinity, 2, createDoomWind(() => 0.75), tint);
}

test("each bundled palette has a distinct effect; unrelated names never opt in", () => {
	const effects = BUNDLED_THEMES.map(effectForTheme);
	assert.ok(effects.every(Boolean));
	assert.equal(new Set(effects).size, BUNDLED_THEMES.length);
	for (const name of ["1337-cyberpunk", "1337-doom-fan", "toString", "__proto__", undefined]) {
		assert.equal(effectForTheme(name), undefined);
	}
});

for (const name of themes) {
	test(`${name}: spinner ticks, not redraws, change the signal; loss is reversible and bounded`, () => {
		const effect = strip(name);
		for (const level of [undefined, "off", "minimal", "MAX", "constructor"]) {
			effect.step(level, 30);
			assert.deepEqual(effect.render(104, 40), []);
		}
		for (const [i, level] of ["low", "medium", "high", "xhigh", "max"].entries()) {
			effect.step(level);
			effect.step(level);
			assert.equal(effect.render(104, 40).length, i + 1);
			assert.match(stripAnsi(effect.render(26, 24).join("")), /[▀▄█]/, "even the narrowest strip is lit");
		}
		const first = effect.render(104, 40);
		assert.equal(first.length, 5);
		const snapshot = [...first];
		assert.equal(first, effect.render(104, 40));
		effect.step("max", 12);
		const last = effect.render(104, 40);
		assert.notDeepEqual(first, last);
		assert.deepEqual(first, snapshot);
		assert.deepEqual(effect.render(25, 40), []);
		assert.equal(effect.render(26, 40).length, 5, "a one-cell margin preserves a 24-column strip");
		assert.deepEqual(effect.render(104, 11), []);
		assert.equal(effect.render(104, 12).length, 1);
		assert.deepEqual(effect.render(104, 40), last, "resizing back preserves the same events");
		for (const ms of [40, 120, 240, 400, 480]) {
			const rows = effect.render(104, 40, ms);
			assert.equal(effect.render(104, 40, ms), rows);
			assert.ok(rows.length <= Math.ceil(5 * (1 - ms / 480)));
			effect.invalidate();
			assert.deepEqual(effect.render(104, 40, ms), rows);
		}
		assert.deepEqual(effect.render(104, 40), last);
		for (let i = 0; i < 10; i++) effect.step("off", 2);
		assert.deepEqual(effect.render(104, 40), []);
	});

	for (const mode of ["truecolor", "256color"] as const) {
		test(`${name} / ${mode}: tint, centered bounds, and a single column per glyph`, () => {
			const effect = strip(name, mode);
			for (let i = 0; i < 13; i++) effect.step("max", 3);
			for (const width of [28, 29, 68, 103, 244, 517]) {
				const span = Math.min(240, width - 4);
				const left = Math.floor((width - span) / 2);
				const rows = effect.render(width, 24);
				assert.equal(rows.length, 5);
				const ansi = rows.join("");
				assert.ok(ansi.includes(backgroundAnsi(tint, mode)));
				assert.match(ansi, mode === "256color" ? /\x1b\[38;5;/ : /\x1b\[38;2;/);
				for (const line of rows) {
					assert.equal(visibleWidth(line), left + span);
					assert.ok(line.startsWith(" ".repeat(left)));
					assert.match(line.replace(/\x1b\[[0-9;]*m/g, ""), /^[ ▄▀█]+$/);
				}
			}
			useTerminalMetrics({ visibleWidth: s => s === "▄" ? 2 : visibleWidth(s) });
			try { assert.deepEqual(effect.render(88, 24), []); }
			finally { useTerminalMetrics(); }
		});
	}

	if (!impulseThemes.includes(name)) {
		test(`${name}: background work speeds up the same motion, not the effort ramp`, () => {
			const busy = strip(name);
			const calm = strip(name);
			const frames = new Set<string>();
			for (let i = 0; i < 32; i++) {
				busy.step("high", 3);
				calm.step("high");
				const rows = busy.render(104, 24);
				assert.equal(rows.length, calm.render(104, 24).length);
				if (i >= 6) frames.add(rows.join(""));
			}
			assert.ok(frames.size > 15, "motion continues at a fixed height");
			assert.notDeepEqual(busy.render(104, 24), calm.render(104, 24));
			for (let i = 0; i < 16; i++) calm.step("high");
			assert.deepEqual(busy.render(104, 24), calm.render(104, 24), "32 ticks at 1.5× equal 48 at rest");
			busy.step("high");
			calm.step("high");
			assert.deepEqual(busy.render(104, 24), calm.render(104, 24), "clearing work keeps the phase");
		});
		continue;
	}
	test(`${name}: work affects the signal, not the height, and old impulses expire`, () => {
		const quiet = strip(name);
		const busy = strip(name);
		let differences = 0;
		for (let tick = 0; tick < 50; tick++) {
			quiet.step("high");
			busy.step("high", tick < 30 ? 39996 : 0);
			const a = quiet.render(104, 24);
			const b = busy.render(104, 24);
			assert.equal(a.length, b.length);
			if (a.join("") !== b.join("")) differences++;
			if (tick >= 40) assert.deepEqual(a, b);
		}
		assert.ok(differences > 3);
	});
}

test("Skynet sweeps both ways and Dark adds a reflected second beam", () => {
	const single = strip("1337-skynet");
	const twin = strip("1337-skynet-dark");
	const positions: number[] = [];
	let crossed = false;
	let separated = false;
	for (let i = 0; i < 55; i++) {
		single.step("low");
		twin.step("low");
		const beam = stripAnsi(single.render(104, 40)[0]).slice(2);
		const pair = stripAnsi(twin.render(104, 40)[0]).slice(2);
		assert.equal(pair, [...pair].reverse().join(""));
		assert.match(pair, /[▀▄█]/);
		if (/\S {50,}\S/.test(pair)) separated = true;
		assert.match(beam, /[▀▄█]/);
		assert.ok(beam.trim().length < 45, "localized scanner, not a full-width flash");
		if (pair.trim().length < 45) crossed = true;
		positions.push(beam.indexOf(beam.trim()) + beam.trim().length / 2);
	}
	assert.ok(crossed && separated, "two distinct beams converge in the middle");
	assert.ok(Math.min(...positions) < 15 && Math.max(...positions) > 85);
	assert.ok(positions.some((x, i) => x > 80 && positions.slice(i).some(y => y < 20)));
});

test("Cyberpunk has quiet frames between tears; Edgerunner uses a different signal palette", () => {
	const cyber = strip("1337-cyberpunk-2077");
	const edge = strip("1337-cyberpunk-2077-edgerunner");
	let torn = 0;
	let bursts = 0;
	let quiet = true;
	for (let i = 0; i < 60; i++) {
		cyber.step("high");
		edge.step("high");
		const rows = cyber.render(84, 30);
		const other = edge.render(84, 30);
		assert.deepEqual(rows.map(stripAnsi), other.map(stripAnsi));
		assert.notDeepEqual(rows, other);
		const hasMagenta = rows.join("").includes(";255;24;176m");
		if (hasMagenta) {
			if (quiet) bursts++;
			torn++;
			assert.ok(!other.join("").includes(";255;24;176m"));
		}
		quiet = !hasMagenta;
	}
	assert.ok(bursts >= 3, "irregular glitches, not one long contiguous glitch per cycle");
	assert.ok(torn > 0 && torn < 55, "magenta is a burst, not a permanent background");
});
