import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Color } from "@earendil-works/pi-tui";
import { createEffectStrip, rgb, tickRandom } from "./effect-strip.ts";

// Two heat samples per cell, from cold soot to bone-white. A zero sample
// shows the active terminal tint, or the terminal default when tint is off.
const COALS: Color[] = [
	0x401916, 0x741d12, 0xa2250f, 0xd3380d, 0xf3510e, 0xff782e,
	0xff9623, 0xffb52c, 0xffd05a, 0xffe49c, 0xfff0bd,
].map(rgb);
const EASE_TICKS = 4;
const STRAIGHT = new Int8Array(10);

/** One direction per uninterrupted stretch of work, independent of effort. */
export function createDoomWind(random: () => number) {
	let active = false;
	let direction = 1;
	let phase = 0;
	let lean = 0;
	return (tasks: number): Readonly<Int8Array> => {
		if (tasks > 0) {
			if (!active) {
				direction = random() < 0.5 ? -1 : 1;
				phase = lean = 0;
				active = true;
			}
			lean = Math.min(1, lean + 1 / EASE_TICKS);
			// At Doom's 10 Hz: 0.75 cycles/s for one task, 2 for six,
			// approaching 2.5 without a hard count cutoff. Keep phase continuous.
			const cyclesPerSecond = 2.5 - 3.5 / (tasks + 1);
			phase = (phase + 2 * Math.PI * cyclesPerSecond / 10) % (2 * Math.PI);
		} else {
			active = false;
			lean = Math.max(0, lean - 1 / EASE_TICKS);
			if (!lean) return STRAIGHT;
		}

		// A travelling ripple, not a swinging pendulum. Each segment leans
		// the same way, with a phase lag so the tip follows the base.
		const offsets = new Int8Array(STRAIGHT.length);
		let bend = 0;
		for (let y = 1; y < offsets.length; y++) {
			bend += 1.15 + 0.9 * Math.sin(phase - y * 0.45);
			// Even the single visible half-row above the base at low effort
			// must stay on the chosen side during a trough.
			offsets[y] = direction * Math.max(active ? 1 : 0, Math.round(lean * bend));
		}
		return offsets;
	};
}

// Heat propagation inspired by Filipe Deschamps. Simulate the upright flame
// independently of the wind so its base stays fixed and repaints need no RNG.
function advance(heat: Float32Array, width: number, height: number, tick: number): void {
	const random = tickRandom(tick);
	const floor = (height - 1) * width;
	for (let row = 0; row < floor; row += width) {
		for (let x = 0; x < width; x++) {
			const source = x - Math.round((random() - 0.5) * 1.8);
			const below = source >= 0 && source < width ? heat[row + width + source] : 0;
			const decay = (0.12 + random() * 1.94) / height;
			heat[row + x] = Math.max(0, below - decay);
		}
	}
	// Slowly moving hot spots give neighboring columns a shared root.
	for (let x = 0; x < width; x++) {
		const fuel = 0.74 + 0.16 * Math.sin(x * 0.51 + tick * 0.23) + 0.12 * Math.sin(x * 0.87 - tick * 0.14) + 0.11 * random();
		heat[floor + x] = height === 1 ? fuel * 0.35 : fuel;
	}
}

/** Only spinner ticks add heat. After settlement, elapsed time dims the last field. */
export function createDoomFire(theme: Pick<Theme, "style">, maxWidth: number, minMargin: number, wind: ReturnType<typeof createDoomWind>, backdrop?: Color) {
	let offsets: Readonly<Int8Array> = STRAIGHT;
	let previous: { width: number; height: number; tick: number; heat: Float32Array } | undefined;
	return createEffectStrip(theme, maxWidth, minMargin, {
		step(tasks) { offsets = wind(tasks); },
		frame(width, height, tick, loss) {
			// Heat lives at most `height` ticks. Rebuild only recent history after a resize or gap.
			const last = previous?.width === width && previous.height === height ? previous : undefined;
			const heat = last?.heat ?? new Float32Array(width * height);
			const steps = last ? Math.min(height, tick - last.tick) : height;
			for (let t = tick - steps + 1; t <= tick; t++) advance(heat, width, height, t);
			previous = { width, height, tick, heat };
			return (x, y) => {
				const source = x - offsets[y];
				if (source < 0 || source >= width) return undefined;
				const intensity = Math.round((Math.min(1, heat[(height - 1 - y) * width + source]) - loss) * COALS.length);
				return intensity > 0 ? COALS[intensity - 1] : undefined;
			};
		},
	}, backdrop);
}
