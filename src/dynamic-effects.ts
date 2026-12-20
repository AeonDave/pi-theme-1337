import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Color } from "@earendil-works/pi-tui";
import { createDoomFire, type createDoomWind } from "./doom-fire.ts";
import { createEffectStrip, MAX_EFFECT_COLUMNS, rgb, tickRandom, type StripSource } from "./effect-strip.ts";
import { paletteEffect } from "./palette-effects.ts";
import { diagnosticHud } from "./diagnostic-hud.ts";

export function effectForTheme(name: string | undefined) {
	switch (name) {
		case "1337": return "Phosphor rain";
		case "1337-amber": return "Amber pulse";
		case "1337-ice": return "Aurora";
		case "1337-cyber": return "Data stream";
		case "1337-neon": return "Synthwave";
		case "1337-cosmos": return "Meteor shower";
		case "1337-cosmic-dark": return "Starfield";
		case "1337-poison": return "Toxic mist";
		case "1337-magma": return "Lava flow";
		case "1337-skynet": return "Red scanner";
		case "1337-skynet-dark": return "Diagnostic HUD";
		case "1337-doom": return "Doom fire";
		case "1337-fallout": return "Geiger glow";
		case "1337-cyberpunk-2077": return "Chroma tear";
		case "1337-cyberpunk-2077-edgerunner": return "Neural overload";
	}
}

type Effect = NonNullable<ReturnType<typeof effectForTheme>>;

export function createDynamicEffect(effect: Effect, theme: Pick<Theme, "style">, maxWidth: number, minMargin: number,
	wind: ReturnType<typeof createDoomWind>, backdrop?: Color, seed = 0) {
	if (effect === "Doom fire") return createDoomFire(theme, maxWidth, minMargin, wind, backdrop);
	let source: StripSource;
	switch (effect) {
		case "Diagnostic HUD": source = diagnosticHud(seed); break;
		case "Geiger glow": source = geigerGlow(); break;
		case "Chroma tear": source = chromaTear(false); break;
		case "Neural overload": source = chromaTear(true); break;
		default: source = paletteEffect(effect);
	}
	return createEffectStrip(theme, maxWidth, minMargin, source, backdrop);
}

// Impulses live on a bounded strip, independent of how often Pi actually paints it.
// Extra work increases their rate, never the number of rows or the clock speed.
const PHOSPHOR = [0x1b2b0a, 0x26440b, 0x3a6311, 0x57931b, 0x82c921, 0xa1e934, 0xc8f96c, 0xe7ff72, 0xf2ffd0].map(rgb);

// A linear tick seed would group almost all the bursts into a single long glitch.
// Mix its high bits down before drawing the first sample.
function impulseRandom(tick: number) {
	const seed = Math.imul(tick, 0x85ebca6b);
	return tickRandom(seed ^ (seed >>> 16));
}

function geigerGlow(): StripSource {
	const hits: { x: number; y: number; energy: number; tick: number }[] = [];
	return {
		step(tasks, height, tick) {
			while (hits.length && tick - hits[0].tick >= 8) hits.shift();
			if (!height) return;
			const random = impulseRandom(tick);
			// Exponential spacing gives Poisson counts per span, capped for dense ticks.
			const rate = (0.006 + height * 0.0023) * (1 + tasks / (tasks + 3));
			let x = 0;
			for (let i = 0; i < 32; i++) {
				x += -Math.log(1 - random()) / rate;
				if (x >= MAX_EFFECT_COLUMNS) break;
				hits.push({ x: Math.floor(x), y: Math.floor(random() ** 1.5 * height), energy: 0.65 + random() * 0.85, tick });
			}
		},
		frame(width, height, tick, loss) {
			const light = new Float32Array(width * height);
			for (let x = 0; x < width; x++) {
				const floor = 0.16 + 0.04 * Math.sin(x * 0.27 - tick * 0.17) + 0.03 * Math.cos(x * 0.79 + tick * 0.28);
				light[x] = floor;
				if (height > 1) light[width + x] = floor * 0.5;
			}
			for (const hit of hits) {
				if (hit.x >= width || hit.y >= height) continue;
				const age = tick - hit.tick;
				const power = hit.energy * 0.79 ** age;
				// Local halo and, for the brighter strikes, an expanding wavefront.
				for (let y = 0; y < height; y++) {
					for (let x = Math.max(0, hit.x - 8); x <= Math.min(width - 1, hit.x + 8); x++) {
						const r = Math.sqrt((x - hit.x) ** 2 + (y - hit.y) ** 2);
						const halo = 0.84 * Math.exp(-1.72 * r) + 0.48 * Math.exp(-0.51 * r);
						const ring = hit.energy > 1 && age < 5 ? 0.34 * Math.exp(-1.69 * Math.abs(r - age * 1.68)) : 0;
						light[y * width + x] += power * (halo + ring);
					}
				}
			}
			return (x, y) => {
				const value = Math.min(1, light[y * width + x]) * (1 - loss);
				return PHOSPHOR[Math.round(value * PHOSPHOR.length) - 1];
			};
		},
	};
}

// Three brightnesses for each channel: carrier, leading edge, trailing edge.
// The offset colors belong to the strip only, not to the editor or transcript.
const CYBER = [0x423b00, 0xb5a900, 0xfcee0a, 0x07404d, 0x09899c, 0x19eaff, 0x520936, 0xad1077, 0xff18b0].map(rgb);
const EDGE = [0x501728, 0xb23047, 0xff5368, 0x004848, 0x009b9b, 0x00e6e6, 0x584617, 0xb99932, 0xffd43b].map(rgb);

function chromaTear(edgerunner: boolean): StripSource {
	const colors = edgerunner ? EDGE : CYBER;
	const tears: { start: number; offset: number; span: number; direction: number; seed: number; tick: number }[] = [];
	return {
		step(tasks, height, tick) {
			while (tears.length && tick - tears[0].tick >= 3) tears.shift();
			if (!height) return;
			const random = impulseRandom(tick);
			const chance = 0.05 + height * 0.026 + 0.3 * tasks / (tasks + 3);
			for (let start = 0; start < MAX_EFFECT_COLUMNS; start += 80) {
				if (random() >= chance) continue;
				const span = 12 + Math.floor(random() * 22);
				const offset = random();
				tears.push({ start, offset, span, direction: random() < 0.5 ? -1 : 1, seed: tick + start, tick });
			}
		},
		frame(width, height, tick, loss) {
			const signal = new Uint8Array(width * height);
			const bar = (x: number, y: number, length: number, color: number) => {
				if (y < 0 || y >= height || x >= width || x + length <= 0) return;
				signal.fill(color, y * width + Math.max(0, x), y * width + Math.min(width, x + length));
			};
			// A travelling broken trace, recognizable even between bursts or at low effort.
			const mid = Math.floor((height - 1) * (1 - loss) / 2);
			for (let x = tick * 2 % 30 - 30; x < width; x += 30) {
				// Packets travel intact, with varying lengths and peak heights.
				const index = (x - tick * 2) / 30;
				const packet = impulseRandom(index);
				const peak = index % 2 === 0 ? height - 1 : mid + Math.ceil(packet() * (height - mid - 1));
				bar(x, mid, 4 + Math.floor(packet() * 5), 3);
				bar(x + 2, mid - 1, 10, 1);
				bar(x + 13, mid, 5, 2);
				bar(x + 20, mid, 4, 3);
				bar(x + 17, 0, 4, 1);
				if (mid > 1) bar(x + 24, mid - 1, 1, 5);
				for (let y = mid + 1; y <= peak; y++) {
					const shift = y - mid;
					bar(x + 4 + 2 * shift, y, 3, y === peak ? 2 : 3);
					if (shift % 2 === 0) bar(x + 14 + shift, y, 4, 1);
				}
			}
			// Keep each band's shape across ticks. Only the channel separation
			// contracts, until the carrier locks back in on settlement.
			for (const tear of tears) {
				const room = Math.min(80, width - tear.start);
				if (room < 24) continue;
				const span = Math.min(room, tear.span);
				const left = tear.start + Math.floor(tear.offset * (room - span));
				const strength = Math.round((3 - (tick - tear.tick)) * (1 - loss));
				if (!strength) continue;
				const random = tickRandom(tear.seed);
				const delta = strength * tear.direction;
				for (let y = 0; y < height; y++) {
					if (y !== mid && random() < 0.28) continue;
					const length = 2 + Math.floor(random() * span * 0.56);
					const x = left + Math.floor(random() * (span - length));
					bar(x - delta, y, length, 6 + strength);
					bar(x + delta, y, length, 3 + strength);
					if (y === mid || random() < 0.45) bar(x, y, length, 3);
				}
			}
			const dim = Math.floor(loss * 3);
			return (x, y) => {
				const code = signal[y * width + x];
				return code && (code - 1) % 3 >= dim ? colors[code - dim - 1] : undefined;
			};
		},
	};
}
