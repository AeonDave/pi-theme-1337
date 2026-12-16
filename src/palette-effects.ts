import { rgb, type StripSource } from "./effect-strip.ts";

// The phase is measured in spinner ticks. Patterns use bottom-up half-cells and
// return signed brightness: positive for the main ramp, negative for the accent.
type Pattern = (width: number, height: number, phase: number) => (x: number, y: number) => number;
const { abs, sin, cos, max, min, floor, round, PI } = Math;

function wrap(x: number, period: number): number {
	return x - period * floor(x / period);
}

// Stable spatial scatter: changing the viewport or repainting never rerolls the stars.
function scatter(i: number): number {
	let n = Math.imul(i + 1, 0x9e3779b1);
	n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
	return ((n ^ (n >>> 13)) >>> 0) / 0x100000000;
}

function scanner(twin: boolean): Pattern {
	return (width, height, phase) => {
		// Record the recent beam path analytically so the trail folds back at
		// either end instead of jumping to the opposite side on reversal.
		const line = new Float32Array(width);
		const radius = max(1.5, width * 0.045);
		for (let age = 0; age <= 6; age += 0.25) {
			const head = (width - 1) * (1 - cos((phase - age) * PI / 28)) / 2;
			for (let x = max(0, floor(head - radius)); x <= min(width - 1, head + radius); x++) {
				const glow = (1 - age / 7) ** 2 * (1 - abs(x - head) / radius);
				line[x] = max(line[x], glow);
			}
		}
		return (x, y) => {
			const beam = twin ? max(line[x], line[width - 1 - x]) : line[x];
			const distance = abs(2 * y + 1 - height) / height;
			return beam * (1.18 - 0.95 * distance ** 2);
		};
	};
}

const rain: Pattern = (_, h, t) => (x, y) => {
	const seed = scatter(x);
	if (seed < 0.61) return 0;
	const fall = t * (0.34 + seed * 0.52) + scatter(x + 317) * (h + 3);
	const age = wrap(fall - (h - 1 - y), h + 3);
	return max(0, 1 - age / min(6, h + 2)) ** 1.5;
};

const pulse: Pattern = (_, h, t) => (x, y) => {
	const d = wrap(x - t * 1.35 + 12, 24) - 12;
	const spike = max(0, 1 - abs(d) / 2.8) - 0.48 * max(0, 1 - abs(d + 3) / 1.8);
	const center = (h - 1) * (0.33 + 0.65 * spike);
	return (0.27 + 0.73 * max(0, 1 - abs(d) / 7)) * max(0, 1 - abs(y - center) / 1.45);
};

const packets: Pattern = (_, h, t) => (x, y) => {
	const reverse = y % 2 !== 0;
	const length = 13 + y % 4 * 3;
	const behind = wrap(t * (1.7 + scatter(y)) + y * 7 - (reverse ? -x : x), length);
	if (behind < 2) return reverse ? -1 : 1;
	if (behind > length * 0.6 || (behind > 4 && behind < 6)) return 0;
	return (reverse ? -0.75 : 0.75) * (1 - behind / length);
};

const synthwave: Pattern = (_, h, t) => (x, y) => {
	const pink = sin(x * 0.19 - t * 0.28);
	const blue = sin(x * 0.13 + t * 0.21);
	const a = 1 - abs(y - (h - 1) * (0.5 + 0.48 * pink)) / 1.6;
	const b = 1 - abs(y - (h - 1) * (0.5 + 0.42 * blue)) / 1.6;
	if (h === 1) return pink > blue ? 0.5 + pink * 0.45 : -(0.5 + blue * 0.45);
	return a >= b ? max(0, a) : -max(0, b);
};

const aurora: Pattern = (_, h, t) => (x, y) => {
	const fold = sin(x * 0.16 + 1.5 * sin(x * 0.06 + t * 0.12) - t * 0.21);
	const base = (h - 1) * (0.31 + 0.22 * fold + 0.08 * sin(x * 0.28 + t * 0.18));
	const ray = 0.76 + 0.14 * fold + 0.1 * cos(x * 1.4 + t * 0.15);
	return ray * max(0, 1 - abs(y - base) / (y < base ? 1.6 : h * 0.86));
};

const mist: Pattern = (_, h, t) => (x, y) => {
	const drift = x * 0.13 - t * 0.12;
	const fog = sin(drift + 1.3 * sin(y * 0.65 + t * 0.09)) + 0.65 * cos(x * 0.29 + y * 0.55 + t * 0.13);
	const density = 1 - y / h;
	return fog < -0.9 ? (fog + 0.82) * density : max(0, 0.38 + fog * 0.32) * density;
};

const lava: Pattern = (_, h, t) => (x, y) => {
	const flow = sin(x * 0.13 - t * 0.13 + sin(y * 0.63 + t * 0.17));
	const crust = cos(x * 0.35 + t * 0.21 - y * 0.6);
	const heat = 0.66 + 0.24 * flow + 0.15 * crust - y / h;
	return heat < 0 ? 0 : 0.2 + 0.78 * heat + 0.18 * max(0, 1 - abs(heat - 0.2) * 8);
};

const stars: Pattern = (w, h, t) => {
	const sky = new Float32Array(w * h);
	for (let i = 0; i < w; i += 5) {
		const x = i + floor(scatter(i) * 5);
		if (x >= w) continue;
		const y = floor(scatter(i + 17) * h);
		const light = 0.58 + 0.42 * sin(scatter(i + 5) * 2 * PI + t * (0.12 + scatter(i) * 0.28));
		sky[y * w + x] = i % 3 === 0 ? -light : light;
		if (light > 0.91) {
			if (x > 0) sky[y * w + x - 1] = 0.26;
			if (x + 1 < w) sky[y * w + x + 1] = 0.26;
		}
	}
	return (x, y) => sky[y * w + x];
};

const meteors: Pattern = (w, h, t) => {
	const sky = new Float32Array(w * h);
	for (let lane = 0; lane < w; lane += 22) {
		const flight = wrap(t * (1.1 + scatter(lane)) + lane * 0.63, 26);
		const head = lane + floor(flight);
		const row = floor((1 - flight / 26) * (h - 1));
		for (let tail = 0; tail < 10; tail++) {
			const x = head - tail;
			const y = row + floor(tail * (h - 1) / 26);
			if (x < 0 || x >= w || y >= h) continue;
			sky[y * w + x] = tail === 0 ? -1 : 0.95 - 0.09 * tail;
		}
	}
	return (x, y) => sky[y * w + x];
};

function pattern(draw: Pattern, main: number[], accent: number[] = []) {
	return { draw, main: main.map(rgb), accent: accent.map(rgb) };
}

const patterns = {
	"Red scanner": pattern(scanner(false), [0x41090e, 0x7d111a, 0xc01821, 0xff293a, 0xff5f6b, 0xffb7b4, 0xfff1ed]),
	"Twin scanner": pattern(scanner(true), [0x37040b, 0x660610, 0x940918, 0xd81220, 0xff293e, 0xff5964, 0xffaba5]),
	"Phosphor rain": pattern(rain, [0x104a25, 0x187839, 0x35b853, 0x78ef74, 0xc6ffd5]),
	"Amber pulse": pattern(pulse, [0x5b340d, 0xa86316, 0xdc8f29, 0xffbd68, 0xfff0c5]),
	"Data stream": pattern(packets, [0x124060, 0x1d7fa6, 0x42e8ff, 0xdce4ff], [0x223471, 0x4768ce, 0x8baeff, 0xb9a0ff]),
	"Synthwave": pattern(synthwave, [0x622758, 0xb03c99, 0xff62da, 0xffbcf3], [0x24386f, 0x397ec1, 0x58dfff, 0xc7faff]),
	"Aurora": pattern(aurora, [0x143651, 0x195483, 0x2479ab, 0x3da9c0, 0x5fe0d5, 0xaff5ff, 0xd8f8ff]),
	"Toxic mist": pattern(mist, [0x0b3826, 0x12613d, 0x218752, 0x43c871, 0x69f29a], [0x382048, 0x713696, 0xb464d2, 0xe17bff]),
	"Lava flow": pattern(lava, [0x45120c, 0x822114, 0xba3217, 0xe94e18, 0xff7926, 0xffb347, 0xffe0c9]),
	"Starfield": pattern(stars, [0x353156, 0x655b92, 0x9489d9, 0xb7aaff, 0xe6f2ff], [0x623e27, 0xb48b47, 0xffda80, 0xfff4c1]),
	"Meteor shower": pattern(meteors, [0x413459, 0x72549f, 0x9b7bce, 0xccaaff, 0xe4e9fc], [0xf9e2af]),
};

export function paletteEffect(name: keyof typeof patterns): StripSource {
	const { draw, main, accent } = patterns[name];
	let phase = 0;
	return {
		step(tasks) {
			phase += 1 + tasks / (tasks + 3);
		},
		frame(width, height, _tick, loss) {
			const sample = draw(width, height, phase);
			return (x, y) => {
				const light = sample(x, y);
				const ramp = light < 0 ? accent : main;
				const index = round(min(1, abs(light)) * (1 - loss) * ramp.length);
				return index ? ramp[index - 1] : undefined;
			};
		},
	};
}
