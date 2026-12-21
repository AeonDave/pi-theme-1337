/**
 * Width-parity check against a real pi checkout — the one invariant the unit
 * tests structurally cannot prove.
 *
 * `frameEditor` pads every row to a fixed column count. It measures with the
 * ruler `width.ts` exposes; the terminal is painted by pi-tui, which measures
 * with its own. If ours ever reads a cluster narrower than pi-tui does, the row
 * is padded past the terminal edge, wraps, and pi's differential renderer loses
 * a row — that is how a stale piece of border survives a repaint (and why pi
 * throws `Rendered line exceeds terminal width` on a differential pass).
 *
 * A unit test can't catch that: measuring the frame with the same ruler that
 * built it cancels the error out. So this drives pi's *real* editor and measures
 * the result with pi's *real* `visibleWidth`.
 *
 * It loads pi-tui through its **package entry**, the same surface `index.ts`
 * imports — so it also catches the other half of the problem: a helper that
 * exists in the repo but not in the published bundle you actually run against
 * (0.83.0 ships no `stripTerminalSequences`; importing it yielded `undefined`
 * and took the TUI down on the first render).
 *
 *   npm run test:parity                        # the installed pi-tui this package develops against
 *   PI_TUI=/path/to/pi-tui/dist/index.js …     # another installed bundle
 *
 * Without the installed development copy it falls back to a pi checkout at ../pi, and skips
 * (exit 0) when neither is found. It is not part of `npm test`; CI runs it as its own step.
 */

import { existsSync } from "node:fs";
import type { Color, Markdown } from "@earendil-works/pi-tui";
import { createCodeCardRenderer } from "../src/code-card-renderer.ts";
import { buildCodeCard, codeCardStyle } from "../src/code-cards.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { editorWidthFor, frameEditor, ROUNDED } from "../src/frame.ts";
import { chooseBox, stripAnsi, useTerminalMetrics } from "../src/width.ts";
import { createDoomWind } from "../src/doom-fire.ts";
import { createDynamicEffect, effectForTheme } from "../src/dynamic-effects.ts";
import { BUNDLED_THEMES } from "../src/config.ts";
import { getMarkdownTheme, loadThemeFromPath, setThemeInstance } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";

const local = (p: string) => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
// The installed bundle is what users run; a source checkout is the fallback, and one whose
// dependencies are not installed cannot even be imported.
const installed = `${local("../node_modules/@earendil-works/pi-tui/")}dist/index.js`;
const entry = process.env.PI_TUI ?? (existsSync(installed) ? installed : `${local("../../pi/")}packages/tui/src/index.ts`);

if (!existsSync(entry)) {
	console.log(`skip: no pi-tui at ${entry} (set PI_TUI to the bundle you run against)`);
	process.exit(0);
}

interface EditorLike {
	focused: boolean;
	setText(text: string): void;
	render(width: number): string[];
}

const tui = (await import(pathToFileURL(entry).href)) as {
	Editor: new (tui: unknown, theme: unknown, options: unknown) => EditorLike;
	visibleWidth?: (s: string) => number;
	truncateToWidth?: (s: string, max: number, ellipsis?: string) => string;
	parseColor?: (hex: string) => Color;
	Markdown: typeof Markdown;
	TuiAltScreen: unknown;
	sliceByColumn: (text: string, start: number, width: number, strict?: boolean) => string;
	stripTerminalSequences: (text: string) => string;
};

// The export surface index.ts depends on must actually be there. A named import
// that resolves to `undefined` is the failure this whole seam exists to survive.
for (const name of ["Editor", "visibleWidth", "truncateToWidth", "Markdown", "TuiAltScreen", "sliceByColumn", "stripTerminalSequences"] as const) {
	if (typeof tui[name] !== "function") {
		console.error(`FAIL: ${entry} exports no callable \`${name}\` — index.ts imports it`);
		process.exit(1);
	}
}
const piVisibleWidth = tui.visibleWidth as (s: string) => number;
const piTruncateToWidth = tui.truncateToWidth as (s: string, max: number, ellipsis?: string) => string;
const { Editor } = tui;

/** The wiring index.ts installs at load time (stripAnsi stays the built-in one). */
const injectPiMetrics = () =>
	useTerminalMetrics({
		visibleWidth: piVisibleWidth,
		truncateToWidth: (text, max, ellipsis = "…") => piTruncateToWidth(text, max, ellipsis),
	});

const nul = (s: string) => s;
const editor = new Editor({ terminal: { rows: 40, columns: 120 }, requestRender() {} }, {
	borderColor: nul,
	selectList: { text: nul, selectedText: nul, description: nul, selectedDescription: nul, scrollIndicator: nul },
}, { paddingX: 1 });
editor.focused = true;

// Scripts that terminals size differently — the cases the hand-rolled mirror got
// wrong: tabs, Indic/Burmese spacing marks, plane-2 wide ideographs, vertical forms.
const CORPUS = [
	"refactor the auth module",
	"perché non funziona? città però",
	"C:\\Users\\novad\\Desktop\\ctf\\web",
	"emoji 👨‍👩‍👧‍👦 e 🇮🇹 e 🎯",
	"check ✓ fail ✗ star ✦ bolt ⚡",
	"日本語のテキスト 한국어 텍스트",
	"สวัสดีครับ ทดสอบ",
	"नमस्ते दुनिया",
	"မြန်မာစာ စမ်းသပ်",
	"العربية اختبار мир текст",
	"con\ttab\tdentro",
	"combining é ü ñ ā café",
	"tangut \u{17000} kana \u{1B000} hexagram ䷀ halffill 〿",
	"vertical ︐︑ forms",
	"…/desktop/ctf · main",
	"a".repeat(240),
	"parola ".repeat(30),
];

const BORDER_LABELS = [
	[{ pre: "\x1b[2manthropic/\x1b[22m\x1b[36mopus-4-8\x1b[39m\x1b[2m · \x1b[22m\x1b[35mxhigh\x1b[39m" }, { flex: "\x1b[36mopus-4-8\x1b[39m", post: "\x1b[2m · \x1b[22m\x1b[35mxhigh\x1b[39m" }, { flex: "\x1b[36mopus-4-8\x1b[39m" }],
	[{ pre: "提供者/模型名称-界 · high" }, { flex: "模型名称-界", post: " · high" }, { flex: "模型名称-界" }],
	[{ pre: "openrouter/नमस्ते-मॉडल · max" }, { flex: "नमस्ते-मॉडल" }],
	[{ pre: "🧑‍💻/model-🎯 · low" }, { flex: "model-🎯" }],
	[{ flex: "gpt-6.1-sol-ultra-long-model-identifier-" + "x".repeat(80) }],
];
const MAX_WIDTH = 100;
const MIN_MARGIN = 2;
const rnd = (n: number) => Math.floor(Math.random() * n);

function sweep(): { cases: number; labelled: number; bad: number; overflow: number; examples: string[] } {
	let cases = 0;
	let labelled = 0;
	let bad = 0;
	let overflow = 0;
	const examples: string[] = [];

	for (let i = 0; i < 5000; i++) {
		const cols = 20 + rnd(120);
		let text = "";
		for (let p = 0, n = 1 + rnd(3); p < n; p++) text += `${CORPUS[rnd(CORPUS.length)]} `;
		if (rnd(4) === 0) text += `\n${CORPUS[rnd(CORPUS.length)]}`;
		editor.setText(text);

		const { fallback, boxWidth, leftMargin } = chooseBox(cols, MAX_WIDTH, MIN_MARGIN);
		const editorWidth = editorWidthFor(boxWidth);
		if (fallback || editorWidth < 4) continue;
		const raw = editor.render(editorWidth); // pi's editor, laid out with pi's ruler
		if (raw.length < 2) continue;

		const rows = frameEditor(raw, {
			boxWidth,
			leftMargin,
			style: ROUNDED,
			border: nul,
			prompt: "›",
			spinner: "⠹",
			statusLeft: i % 2 === 0 ? " ~/…/ctf · main" : [
				{ pre: " ~/…/project/ctf", flex: " · feature/long-session-metadata · città 日本語" },
				{ pre: " ~/…/project/ctf" },
				{ pre: " …/ctf" },
			],
			statusRight: i % 2 === 0 ? "60.0k · 22% " : [
				{ pre: "[▰▰▰▰▰] 182.0k/200k · 91% · ~$0.250 +$0.12 · 💻 Dev " },
				{ pre: "182.0k · 91% · ~$0.250 · 💻 Dev " },
				{ pre: "91% · ", flex: "💻 Dev", post: " " },
				{ pre: "91% " },
			],
			// The top border's one label, in shapes terminals size differently.
			borderLabel: BORDER_LABELS[i % BORDER_LABELS.length],
			flowLabel: [undefined, "● Flow ↗", "◌ Flow", "! Flow", "● Flow  ⚠ 12 ↗"][i % 5],
		});
		cases++;
		if (/[^─╭╮ ]/.test(stripAnsi(rows[0] ?? ""))) labelled++;

		const want = leftMargin + boxWidth;
		for (const row of rows) {
			const got = piVisibleWidth(row); // measured the way the terminal will paint it
			if (got === want) continue;
			bad++;
			if (got > cols) overflow++;
			if (examples.length < 5) {
				examples.push(`    cols=${cols} got=${got} want=${want} text=${JSON.stringify(text.slice(0, 60))}`);
			}
		}
	}
	return { cases, labelled, bad, overflow, examples };
}

const report = (label: string, r: ReturnType<typeof sweep>) => {
	console.log(`${label}: ${r.cases} framed renders (${r.labelled} with a border label), ${r.bad} mis-measured rows, ${r.overflow} wider than the terminal`);
	for (const line of r.examples) console.log(line);
};

/**
 * The effect strip opens the editor's block in production, so its rows get the
 * same proof as the frame: every palette's effect, in both color modes, rendered
 * by the real theme loader and measured with pi-tui's own ruler.
 */
function effectSweep(): { cases: number; bad: number; overflow: number; examples: string[] } {
	if (typeof tui.parseColor !== "function") {
		console.error(`FAIL: ${entry} exports no callable \`parseColor\` — index.ts imports it`);
		process.exit(1);
	}
	const tint = tui.parseColor("#11130f");
	const effects = BUNDLED_THEMES.flatMap(name => (["truecolor", "256color"] as const).map(mode => ({
		name,
		effect: createDynamicEffect(effectForTheme(name)!,
			loadThemeFromPath(fileURLToPath(new URL(`../themes/${name}.json`, import.meta.url)), mode), Infinity, MIN_MARGIN, createDoomWind(() => 0.6), tint),
	})));
	const levels = ["low", "medium", "high", "xhigh", "max"] as const;
	let cases = 0;
	let bad = 0;
	let overflow = 0;
	const examples: string[] = [];
	for (let i = 0; i < 3000; i++) {
		const cols = 20 + rnd(281); // past the 240-column cap and its centering
		const rows = 12 + rnd(29);
		const available = i % 2 ? Infinity : 1 + rnd(5);
		for (const { name, effect } of effects) {
			effect.step(levels[rnd(levels.length)], rnd(4) ? 0 : rnd(40_000));
			const strip = effect.render(cols, rows, 0, available);
			if (strip.length > available) throw new Error(`${name} exceeded its ${available}-row dock budget`);
			if (strip.length === 0) continue;
			cases++;
			const { boxWidth } = chooseBox(cols, Infinity, MIN_MARGIN);
			const width = Math.min(boxWidth, 240);
			const want = Math.max(0, Math.floor((cols - width) / 2)) + width;
			for (const row of strip) {
				const got = piVisibleWidth(row);
				if (got === want) continue;
				bad++;
				if (got > cols) overflow++;
				if (examples.length < 5) examples.push(`    ${name} cols=${cols} rows=${rows} got=${got} want=${want}`);
			}
		}
	}
	return { cases, bad, overflow, examples };
}

function cardSweep(): number {
	const metrics = { visibleWidth: piVisibleWidth, sliceByColumn: tui.sliceByColumn, stripAnsi: tui.stripTerminalSequences };
	let cases = 0;
	for (const name of BUNDLED_THEMES) for (const mode of ["truecolor", "256color"] as const) {
		const theme = loadThemeFromPath(fileURLToPath(new URL(`../themes/${name}.json`, import.meta.url)), mode);
		for (const width of [10, 17, 40, 79, 120, 241]) {
			const body = "const label = '界🙂 e\u0301 │';\n\n    return label;";
			const card = buildCodeCard({
				body, language: "ts", width, paddingX: 1, metrics,
				highlight: code => code.split("\n").map(line => theme.fg("mdCodeBlock", line)),
				...codeCardStyle(theme),
			});
			if (!card || card.lines.some(line => piVisibleWidth(line) !== width)) throw new Error(`${name}/${mode}: missing or mismeasured card at ${width}`);
			cases++;
		}
	}
	return cases;
}

function promptSweep(): number {
	const metrics = { visibleWidth: piVisibleWidth, sliceByColumn: tui.sliceByColumn, stripAnsi: tui.stripTerminalSequences };
	let cases = 0;
	for (const name of BUNDLED_THEMES) for (const mode of ["truecolor", "256color"] as const) {
		const theme = loadThemeFromPath(fileURLToPath(new URL(`../themes/${name}.json`, import.meta.url)), mode);
		setThemeInstance(theme);
		const cards = createCodeCardRenderer({ Markdown: tui.Markdown, metrics, isActive: () => true });
		try {
			const installed = cards.enable(codeCardStyle(theme));
			if (!installed.ok) throw new Error(installed.reason);
			for (const padding of [0, 1]) {
				// Exercise the chosen bundle's Markdown, not a component bound
				// to the development SDK's copy of pi-tui.
				const prompt = new tui.Markdown("Review **this** 界🙂 e\u0301 │\n\n- first\n- second", padding, 1, getMarkdownTheme(), {
					color: text => theme.fg("userMessageText", text), bgColor: text => theme.bg("userMessageBg", text),
				}, {
					preserveOrderedListMarkers: true, preserveBackslashEscapes: true,
					transform: text => cards.observe(text, { messageType: "user", isStreaming: false }),
				});
				for (const width of [14, 17, 40, 79, 120, 241]) {
					const lines = prompt.render(width);
					if (!metrics.stripAnsi(lines[0]).trim().startsWith("╭─ > ") || !lines[0].includes(theme.bold(theme.fg("accent", ">"))) ||
						!lines[1].includes(theme.fg("accent", "│")) || lines.some(line => piVisibleWidth(line) !== width)) {
						throw new Error(`${name}/${mode}: missing or mismeasured user frame at ${width}, padding ${padding}`);
					}
					cases++;
				}
			}
		} finally { cards.dispose(); }
	}
	return cases;
}

// The pass that must hold: production geometry, end to end, against a real editor.
injectPiMetrics();
const injected = sweep();
report("pi-tui ruler (production)", injected);
console.log(`code cards (production): ${cardSweep()} renders in two color modes, all exact`);
console.log(`sent prompts (production): ${promptSweep()} renders in two color modes, all exact`);
const strips = effectSweep();
console.log(`effect strips (production): ${strips.cases} strip renders across ${BUNDLED_THEMES.length} palettes in two color modes, ${strips.bad} mis-measured rows, ${strips.overflow} wider than the terminal`);
for (const line of strips.examples) console.log(line);

// Diagnostic: how far the dependency-free mirror in width.ts has drifted from
// pi-tui. Production no longer depends on it — only the unit tests do — so this
// reports rather than fails. A number climbing here means the mirror is rotting.
useTerminalMetrics();
const mirror = sweep();
report("built-in mirror (tests only)", mirror);
if (mirror.bad > 0) console.log("  ^ the mirror has drifted from pi-tui — harmless in production, but fix it before trusting the unit tests");

if (injected.bad > 0 || strips.bad > 0) process.exit(1);
