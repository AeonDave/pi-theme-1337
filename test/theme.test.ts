import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { colorToHex, indexedColor } from "@earendil-works/pi-tui";
import { loadThemeFromPath, type ThemeBg, type ThemeColor } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";

interface Theme {
	name: string;
	export: { pageBg: string; cardBg: string; infoBg: string };
	vars?: Record<string, string | number>;
	colors: Record<string, string | number>;
}

const themesDir = join(import.meta.dirname, "..", "themes");
const files = readdirSync(themesDir).filter((f) => f.endsWith(".json"));
const themes = new Map<string, Theme>(files.map((f) => [f, JSON.parse(readFileSync(join(themesDir, f), "utf8")) as Theme]));

const HEX = /^#[0-9a-fA-F]{6}$/;
function isColorLiteral(v: string | number): boolean {
	return typeof v === "number" ? v >= 0 && v <= 255 : v === "" || HEX.test(v);
}

function resolveColor(theme: Theme, key: string): string {
	const value = theme.colors[key] ?? theme.vars?.[key];
	if (typeof value !== "string") throw new TypeError(`${theme.name}: ${key} is not a truecolor value`);
	const resolved = HEX.test(value) ? value : theme.vars?.[value];
	assert.ok(typeof resolved === "string" && HEX.test(resolved), `${theme.name}: cannot resolve ${key}`);
	return resolved;
}

function relativeLuminance(hex: string): number {
	const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
	const [r, g, b] = channels.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrastRatio(a: string, b: string): number {
	const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
	return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function rgbChannels(hex: string): [number, number, number] {
	return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as [number, number, number];
}

function hslSaturation(hex: string): number {
	const [r8, g8, b8] = rgbChannels(hex);
	const [r, g, b] = [r8, g8, b8].map((channel) => channel / 255);
	const max = Math.max(r ?? 0, g ?? 0, b ?? 0);
	const min = Math.min(r ?? 0, g ?? 0, b ?? 0);
	const lightness = (max + min) / 2;
	return max === min ? 0 : (max - min) / (1 - Math.abs(2 * lightness - 1));
}

function hslHue(hex: string): number {
	const [r8, g8, b8] = rgbChannels(hex);
	const [r, g, b] = [r8, g8, b8].map((channel) => channel / 255);
	const max = Math.max(r ?? 0, g ?? 0, b ?? 0);
	const min = Math.min(r ?? 0, g ?? 0, b ?? 0);
	const delta = max - min;
	if (delta === 0) return 0;
	const hue = max === r
		? 60 * (((g ?? 0) - (b ?? 0)) / delta % 6)
		: max === g
			? 60 * (((b ?? 0) - (r ?? 0)) / delta + 2)
			: 60 * (((r ?? 0) - (g ?? 0)) / delta + 4);
	return (hue + 360) % 360;
}

function hueDistance(a: number, b: number): number {
	const direct = Math.abs(a - b);
	return Math.min(direct, 360 - direct);
}

test("the bundled palettes ship", () => {
	assert.deepEqual(files.sort(), [
		"1337-amber.json",
		"1337-cosmic-dark.json",
		"1337-cosmos.json",
		"1337-cyber.json",
		"1337-cyberpunk-2077-edgerunner.json",
		"1337-cyberpunk-2077.json",
		"1337-doom.json",
		"1337-fallout.json",
		"1337-ice.json",
		"1337-magma.json",
		"1337-neon.json",
		"1337-poison.json",
		"1337-skynet-dark.json",
		"1337-skynet.json",
		"1337.json",
	]);
});

test("each theme's name matches its filename and declares canonical dark metadata", () => {
	for (const [file, theme] of themes) {
		assert.equal(theme.name, file.replace(/\.json$/, ""), `${file}`);
		const raw = JSON.parse(readFileSync(join(themesDir, file), "utf8")) as { $schema?: string; appearance?: string };
		assert.equal(raw.$schema, "https://pi.dev/schemas/theme.schema.json", `${file}: canonical published schema URL`);
		assert.equal(raw.appearance, "dark", `${file}: palette must explicitly target dark terminals`);
	}
});

const schemaPath = join(import.meta.dirname, "..", "node_modules", "@earendil-works", "pi-coding-agent", "schemas", "theme.schema.json");
const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as { additionalProperties: boolean; properties: { colors: { properties: Record<string, unknown> } } };
const colorRoles = Object.keys(schema.properties.colors.properties).sort();

test("all palettes satisfy the installed host's published top-level theme schema", () => {
	assert.equal(schema.additionalProperties, false, "keep the test pinned to the published strict contract");
	for (const [file, theme] of themes) {
		assert.deepEqual(Object.keys(theme).filter((key) => !(key in schema.properties)), [], `${file}: unknown top-level fields`);
	}
});

test("bundled sidecars retain tint without shipping avatars or image assets", () => {
	for (const name of ["1337-cosmic-dark", "1337-cyberpunk-2077", "1337-cyberpunk-2077-edgerunner", "1337-doom", "1337-fallout", "1337-skynet", "1337-skynet-dark"]) {
		const extra = JSON.parse(readFileSync(join(themesDir, `${name}.pi1337`), "utf8")) as { background?: string; avatar?: unknown };
		assert.equal(extra.background, "on");
		assert.equal(extra.avatar, undefined, `${name}: bundled themes stay image-free`);
	}
	const bundledPngs = readdirSync(themesDir, { recursive: true }).filter((file) => String(file).toLowerCase().endsWith(".png"));
	assert.deepEqual(bundledPngs, [], "bundled themes must contain no PNG assets");
});

test("bundled spinner colors remain readable on the terminal and any tinted palette background", () => {
	for (const [file, theme] of themes) {
		const sidecar = JSON.parse(readFileSync(join(themesDir, file.replace(/\.json$/, ".pi1337")), "utf8")) as {
			background?: string;
			spinner?: { color?: unknown };
		};
		const spinnerColor = typeof sidecar.spinner?.color === "string"
			? sidecar.spinner.color
			: resolveColor(theme, "accent");
		const backgrounds = ["#1e1e1e"];
		if (sidecar.background === "on") {
			assert.equal(theme.export.pageBg, resolveColor(theme, "void"), `${file}: live terminal tint must match the palette`);
			backgrounds.push(theme.export.pageBg);
		}
		for (const background of backgrounds) {
			const ratio = contrastRatio(spinnerColor, background);
			assert.ok(ratio >= 4.5, `${file}: spinner on ${background} is only ${ratio.toFixed(2)}:1 (<4.5)`);
		}
	}
});

for (const [file, theme] of themes) {
	test(`${file} covers every color role in the installed Pi schema`, () => {
		assert.deepEqual(Object.keys(theme.colors).sort(), colorRoles);
	});

	test(`${file}: every color value is a hex/index literal or resolves through vars`, () => {
		const vars = theme.vars ?? {};
		for (const [key, value] of Object.entries(theme.colors)) {
			if (isColorLiteral(value)) continue;
			assert.ok(typeof value === "string" && value in vars, `${file} token ${key}: "${value}" is not a literal or known var`);
			assert.ok(isColorLiteral(vars[value]), `${file} var ${value} → "${vars[value]}" is not a valid color`);
		}
	});

	test(`${file}: unchanged diff text stays readable on successful tool output`, () => {
		const ratio = contrastRatio(resolveColor(theme, "toolDiffContext"), resolveColor(theme, "toolSuccessBg"));
		assert.ok(ratio >= 4.5, `${file}: diff context on toolSuccessBg is only ${ratio.toFixed(2)}:1`);
	});
}

test("the default 1337 palette stays green phosphor with mapped amber UI exceptions", () => {
	const theme = themes.get("1337.json") as Theme;
	const vars = theme.vars ?? {};
	// Only these named vars may leave the green ramp; their approved semantic
	// roles are checked below so a new amber value cannot leak into body/syntax.
	const allowedNonGreen = new Set(["accent", "amber", "caution", "errBg"]);
	for (const [name, value] of Object.entries(vars)) {
		if (allowedNonGreen.has(name) || typeof value !== "string" || !HEX.test(value)) continue;
		const [r, g, b] = rgbChannels(value);
		assert.ok(g >= r && g >= b, `var ${name} (${value}) is not green-dominant`);
	}
	for (const [variable, roles] of Object.entries({
		accent: ["accent", "customMessageLabel", "mdLink", "mdListBullet", "syntaxKeyword"],
		amber: ["error", "toolDiffRemoved"],
		caution: ["warning", "syntaxNumber", "bashMode"],
		errBg: ["toolErrorBg"],
	})) {
		for (const role of roles) assert.equal(theme.colors[role], variable, `${role} is the mapped ${variable} exception`);
	}
	assert.ok(hslHue(resolveColor(theme, "text")) >= 75 && hslHue(resolveColor(theme, "text")) <= 130, "base CRT body stays yellow-green phosphor");
	assert.ok(hslHue(resolveColor(theme, "accent")) >= 30 && hslHue(resolveColor(theme, "accent")) <= 65, "base UI accent stays amber/gold");
	for (const role of ["syntaxComment", "syntaxKeyword", "syntaxFunction", "syntaxVariable", "syntaxString", "syntaxNumber", "syntaxType", "syntaxOperator", "syntaxPunctuation"]) {
		const hue = hslHue(resolveColor(theme, role));
		assert.ok((hue >= 25 && hue <= 65) || (hue >= 75 && hue <= 155), `${role} hue ${hue.toFixed(1)} stays in the green/amber CRT family`);
	}
});

test("the default CRT palette and Poison retain distinct green families and accents", () => {
	const crt = themes.get("1337.json") as Theme;
	const poison = themes.get("1337-poison.json") as Theme;
	const crtBodyHue = hslHue(resolveColor(crt, "text"));
	const poisonBodyHue = hslHue(resolveColor(poison, "text"));
	assert.ok(crtBodyHue >= 75 && crtBodyHue <= 130, "default body remains yellow-green phosphor");
	assert.ok(poisonBodyHue >= 125 && poisonBodyHue <= 175, "Poison body remains emerald-green");
	assert.ok(hueDistance(crtBodyHue, poisonBodyHue) >= 18, "default and Poison body hues stay perceptibly distinct");
	const crtAccentHue = hslHue(resolveColor(crt, "accent"));
	const poisonAccentHue = hslHue(resolveColor(poison, "accent"));
	assert.ok(crtAccentHue >= 30 && crtAccentHue <= 65, "default accent remains amber/gold");
	assert.ok(poisonAccentHue >= 260 && poisonAccentHue <= 350, "Poison accent remains orchid/violet");
	assert.ok(hueDistance(crtAccentHue, poisonAccentHue) >= 80, "default and Poison accents stay in separate hue families");
});

test("chromatic palettes stay vivid: broad RGB range and at least 60% HSL saturation", () => {
	for (const [file, theme] of themes) {
		if (file === "1337-skynet.json") continue; // Skynet follows Termovision's white HUD on red-tinted black.
		const hex = resolveColor(theme, "text");
		const channels = rgbChannels(hex);
		const range = Math.max(...channels) - Math.min(...channels);
		assert.ok(range >= 85, `${file}: body ${hex} has only ${range} RGB channel range (<85)`);
		assert.ok(hslSaturation(hex) >= 0.6, `${file}: body ${hex} has only ${(hslSaturation(hex) * 100).toFixed(1)}% HSL saturation (<60%)`);
	}
});

test("Cosmic Dark keeps Cosmos's gold stars above darker blue-black surfaces", () => {
	const cosmic = themes.get("1337-cosmic-dark.json") as Theme;
	const cosmos = themes.get("1337-cosmos.json") as Theme;
	for (const role of ["void", "panel", "userBg", "okBg", "errBg"]) {
		assert.ok(relativeLuminance(resolveColor(cosmic, role)) < relativeLuminance(resolveColor(cosmos, role)), role);
	}
	const [r, g, b] = rgbChannels(cosmic.export.pageBg);
	assert.ok(r < g && g < b && b <= 16, "keep a hint of blue in the black background");
	const gold = hslHue(resolveColor(cosmic, "accent"));
	assert.ok(gold >= 35 && gold <= 55, "star-gold accent");
	assert.ok(hueDistance(hslHue(resolveColor(cosmic, "syntaxKeyword")), hslHue(resolveColor(cosmic, "syntaxFunction"))) > 90);
});

test("Doom keeps its olive-steel, bone-sand, rust and plasma identity apart from all other palettes", () => {
	const doom = themes.get("1337-doom.json") as Theme;
	const voidRgb = rgbChannels(resolveColor(doom, "void"));
	const panelRgb = rgbChannels(resolveColor(doom, "panel"));
	for (const [name, [r, g, b]] of [["void", voidRgb], ["panel", panelRgb]] as const) {
		assert.ok(Math.max(r, g, b) <= 64 && g >= r && r >= b, `${name} stays dark olive gunmetal`);
	}
	const body = resolveColor(doom, "text");
	assert.ok(hslHue(body) >= 35 && hslHue(body) <= 55 && hslSaturation(body) >= 0.6, `body ${body} stays vivid bone/sand`);
	const accent = resolveColor(doom, "accent");
	const [red, green, blue] = rgbChannels(accent);
	assert.ok(red >= 200 && red - green >= 60 && red - blue >= 60 && hslHue(accent) >= 10 && hslHue(accent) <= 30, `accent ${accent} stays rust-orange`);
	const successHue = hslHue(resolveColor(doom, "success"));
	assert.ok(successHue >= 65 && successHue <= 110, `success hue ${successHue.toFixed(1)} stays acid green`);
	assert.ok(hslHue(resolveColor(doom, "syntaxFunction")) >= 245 && hslHue(resolveColor(doom, "syntaxFunction")) <= 285, "syntaxFunction stays plasma violet");
	assert.ok(hslHue(resolveColor(doom, "syntaxType")) >= 190 && hslHue(resolveColor(doom, "syntaxType")) <= 235, "syntaxType stays steel blue");

	for (const [name, other] of themes) {
		if (other === doom) continue;
		const bodyDelta = deltaE(body, resolveColor(other, "text"));
		const accentDelta = deltaE(accent, resolveColor(other, "accent"));
		const combinedDelta = Math.hypot(bodyDelta, accentDelta) / Math.SQRT2 * 100;
		assert.ok(combinedDelta >= 12, `Doom body/accent are only ${combinedDelta.toFixed(1)} OKLab ΔE from ${name} (<12)`);
	}

	const sidecar = JSON.parse(readFileSync(join(themesDir, "1337-doom.pi1337"), "utf8"));
	assert.deepEqual(sidecar, {
		background: "on",
		spinner: { frames: ["▁", "▃", "▅", "▇", "▆", "▄", "▂"], intervalMs: 100 },
	});
});

test("Skynet follows the Termovision HUD color hierarchy", () => {
	const theme = themes.get("1337-skynet.json") as Theme;
	for (const role of ["text", "toolOutput", "mdHeading", "toolTitle", "userMessageText"]) {
		const body = rgbChannels(resolveColor(theme, role));
		assert.ok(Math.min(...body) >= 180, `${role} stays bright and near-white`);
		assert.ok(body[0] >= body[1] && body[1] >= body[2] && body[0] - body[2] <= 70, `${role} keeps a restrained warm-white tint`);
	}

	const accentHex = resolveColor(theme, "accent");
	const [red, green, blue] = rgbChannels(accentHex);
	assert.ok(red >= 180 && red - green >= 70 && red - blue >= 70, `accent ${accentHex} remains a vivid red HUD cue`);
	assert.ok(hslSaturation(accentHex) >= 0.6, `accent ${accentHex} remains saturated`);

	for (const role of ["void", "panel", "selectedBg", "userMessageBg", "customMessageBg", "toolPendingBg", "toolSuccessBg", "toolErrorBg"]) {
		const hex = resolveColor(theme, role);
		const [r, g, b] = rgbChannels(hex);
		assert.ok(Math.max(r, g, b) <= 128, `${role} ${hex} stays a dark HUD surface`);
		assert.ok(r >= g && r >= b, `${role} ${hex} keeps the red-tinted-black palette identity`);
	}
	const border = rgbChannels(resolveColor(theme, "border"));
	assert.ok(border[0] >= border[1] && border[0] >= border[2], "HUD borders stay in the crimson family");
});

test("Skynet Dark preserves the red-on-near-black variant and shares the HUD loader tint", () => {
	const theme = themes.get("1337-skynet-dark.json") as Theme;
	const bodyHex = resolveColor(theme, "text");
	const [bodyRed, bodyGreen, bodyBlue] = rgbChannels(bodyHex);
	assert.ok(bodyRed - bodyGreen >= 70 && bodyRed - bodyBlue >= 70, `body ${bodyHex} stays visibly red`);
	assert.ok(hslSaturation(bodyHex) >= 0.6, `body ${bodyHex} stays saturated`);
	for (const role of ["void", "panel", "selectedBg"]) {
		const hex = resolveColor(theme, role);
		const [r, g, b] = rgbChannels(hex);
		assert.ok(Math.max(r, g, b) <= 80, `${role} ${hex} stays near-black`);
		assert.ok(r >= g && r >= b, `${role} ${hex} stays red-tinted`);
	}

	const mainSidecar = JSON.parse(readFileSync(join(themesDir, "1337-skynet.pi1337"), "utf8")) as { background?: string; spinner?: unknown };
	const darkSidecar = JSON.parse(readFileSync(join(themesDir, "1337-skynet-dark.pi1337"), "utf8")) as { background?: string; spinner?: unknown };
	assert.equal(darkSidecar.background, "on");
	assert.deepEqual(darkSidecar.spinner, mainSidecar.spinner, "dark Skynet keeps the same crimson pyramid profile");
});

// Theme.colors contains the source RGB even in 256-color mode. Read the actual
// escape sequences Pi emits and let pi-tui resolve its fixed palette indices.
function indexedHex(ansi: string): string {
	const match = /^\x1b\[(?:38|48);5;(\d+)m$/.exec(ansi);
	assert.ok(match && Number(match[1]) >= 16, `expected a fixed ANSI palette index, got ${JSON.stringify(ansi)}`);
	return colorToHex(indexedColor(Number(match[1])));
}

const syntaxRoles = ["syntaxComment", "syntaxKeyword", "syntaxFunction", "syntaxVariable", "syntaxString", "syntaxNumber", "syntaxType", "syntaxOperator", "syntaxPunctuation"] as const;
const statusRoles = ["accent", "error", "warning", "success"] as const;
const markdownRoles = ["mdHeading", "mdLink", "mdLinkUrl", "mdCode", "mdCodeBlock", "mdCodeBlockBorder", "mdQuote", "mdQuoteBorder", "mdHr", "mdListBullet"] as const;

for (const mode of ["truecolor", "256color"] as const) {
	test(`Pi ${mode} keeps text readable and status, syntax and brightness tiers distinct`, () => {
		for (const [file, theme] of themes) {
			const host = loadThemeFromPath(join(themesDir, file), mode);
			const fg = (key: ThemeColor) => mode === "256color" ? indexedHex(host.getFgAnsi(key)) : colorToHex(host.colors[key]);
			const bg = (key: ThemeBg) => mode === "256color" ? indexedHex(host.getBgAnsi(key)) : colorToHex(host.colors[key]);
			// The terminal background is either untouched or set via OSC 11, never indexed.
			const terminal = { void: resolveColor(theme, "void"), untinted: "#1e1e1e" };
			const tools = { toolPendingBg: bg("toolPendingBg"), toolSuccessBg: bg("toolSuccessBg"), toolErrorBg: bg("toolErrorBg") };
			const messages = { userMessageBg: bg("userMessageBg"), customMessageBg: bg("customMessageBg") };
			const check = (roles: readonly ThemeColor[], surfaces: Record<string, string>, minimum = 4.5) => {
				for (const role of roles) {
					const color = fg(role);
					for (const [name, surface] of Object.entries(surfaces)) {
						const ratio = contrastRatio(color, surface);
						assert.ok(ratio >= minimum, `${file}: ${role} on ${name} is ${ratio.toFixed(2)}:1 (<${minimum})`);
					}
				}
			};
			const bodyMinimum = mode === "truecolor" ? 7 : 4.5;
			check(["text", "toolOutput"], { void: terminal.void, ...tools }, bodyMinimum);
			check(["userMessageText"], { userMessageBg: messages.userMessageBg }, bodyMinimum);
			check(["customMessageText"], { customMessageBg: messages.customMessageBg }, bodyMinimum);
			check(["customMessageLabel"], { customMessageBg: messages.customMessageBg });
			check(["text", "dim", "muted", ...statusRoles], { ...terminal, ...tools, ...messages, selectedBg: bg("selectedBg") });
			check(["toolTitle", "toolOutput"], { ...terminal, ...tools });
			check(syntaxRoles, { ...terminal, ...tools, ...messages });
			check(markdownRoles, { ...terminal, ...messages });
			check(["searchMatchText"], { searchMatchBg: bg("searchMatchBg") });
			check(["scrollbarThumb"], { scrollbarTrack: fg("scrollbarTrack") });
			check(["thinkingMax"], terminal);
			assert.notEqual(fg("thinkingMax"), fg("thinkingXhigh"), file + ": max should stand out from xhigh");
			check(["toolDiffAdded", "toolDiffContext"], { ...terminal, toolSuccessBg: tools.toolSuccessBg });
			check(["toolDiffRemoved"], { ...terminal, toolErrorBg: tools.toolErrorBg });

			const tiers = ["border", "dim", "muted", "text"] as const;
			for (let i = 1; i < tiers.length; i++) {
				const gap = relativeLuminance(fg(tiers[i])) - relativeLuminance(fg(tiers[i - 1]));
				assert.ok(mode === "truecolor" ? gap >= 0.02 : gap > 0, `${file}: ${tiers[i - 1]}→${tiers[i]} lacks the luminance tier gap`);
			}
			assert.equal(new Set(statusRoles.map(fg)).size, statusRoles.length, `${file}: status colors collide`);
			for (const [a, b] of [["syntaxKeyword", "syntaxType"], ["syntaxFunction", "syntaxVariable"], ["syntaxString", "syntaxComment"]] as const) {
				assert.notEqual(fg(a), fg(b), `${file}: ${a}/${b} should remain visually distinct`);
			}
		}
	});
}

test("truecolor preserves syntax variety, thinking brightness and semantic separation", () => {
	const thinkingRoles = ["thinkingOff", "thinkingMinimal", "thinkingLow", "thinkingMedium", "thinkingHigh", "thinkingXhigh"];
	for (const [file, theme] of themes) {
		const syntaxColors = syntaxRoles.map((role) => resolveColor(theme, role).toLowerCase());
		assert.ok(new Set(syntaxColors).size >= 6, `${file}: syntax needs at least six distinct colors`);
		const luminances = thinkingRoles.map((role) => relativeLuminance(resolveColor(theme, role)));
		for (let i = 1; i < luminances.length; i++) {
			assert.ok((luminances[i] ?? 0) > (luminances[i - 1] ?? 0), `${file}: ${thinkingRoles[i]} must be brighter than ${thinkingRoles[i - 1]}`);
		}
		for (const [left, right] of [["accent", "error"], ["accent", "warning"], ["success", "error"], ["warning", "error"]]) {
			const delta = deltaE(resolveColor(theme, left), resolveColor(theme, right)) * 100;
			assert.ok(delta >= 8, `${file}: ${left}/${right} separation is only ${delta.toFixed(1)} OKLab ΔE (<8)`);
		}
	}
});

// Every failure is listed, so one run names all the palettes that need work.
function assertPairsApart(pairs: readonly (readonly [ThemeColor, ThemeColor])[]): void {
	const failures: string[] = [];
	for (const [file, theme] of themes) {
		const indexed = loadThemeFromPath(join(themesDir, file), "256color");
		for (const [a, b] of pairs) {
			const delta = deltaE(resolveColor(theme, a), resolveColor(theme, b)) * 100;
			if (delta < 8) failures.push(`${file}: ${a}/${b} separation is only ${delta.toFixed(1)} OKLab ΔE (<8)`);
			if (indexedHex(indexed.getFgAnsi(a)) === indexedHex(indexed.getFgAnsi(b))) failures.push(`${file}: ${a}/${b} share one color in 256-color mode`);
		}
	}
	assert.deepEqual(failures, []);
}

test("the max thinking level stands apart from every other level", () => {
	assertPairsApart((["thinkingOff", "thinkingMinimal", "thinkingLow", "thinkingMedium", "thinkingHigh", "thinkingXhigh"] as const).map((level) => ["thinkingMax", level] as const));
});

test("strings stand apart from variables, keywords and functions", () => {
	assertPairsApart((["syntaxVariable", "syntaxKeyword", "syntaxFunction"] as const).map((role) => ["syntaxString", role] as const));
});

test("success stands apart from body text and added lines from unchanged ones", () => {
	assertPairsApart([["success", "text"], ["toolDiffAdded", "toolDiffContext"]]);
});

// Pi's own tool box shows the outcome by its background alone when the redesign
// is off. The surfaces are near black, so they get their own minimum. Truecolor
// only: the 256-color cube has no step between black and a channel value of 95.
test("success and error tool backgrounds are distinguishable", () => {
	const failures: string[] = [];
	for (const [file, theme] of themes) {
		const delta = deltaE(resolveColor(theme, "toolSuccessBg"), resolveColor(theme, "toolErrorBg")) * 100;
		if (delta < 3.5) failures.push(`${file}: toolSuccessBg/toolErrorBg separation is only ${delta.toFixed(1)} OKLab ΔE (<3.5)`);
	}
	assert.deepEqual(failures, []);
});

test("the selection background lifts off the page", () => {
	const failures: string[] = [];
	for (const [file, theme] of themes) {
		const ratio = contrastRatio(resolveColor(theme, "selectedBg"), resolveColor(theme, "void"));
		if (ratio < 1.2) failures.push(`${file}: selectedBg on the page is only ${ratio.toFixed(2)}:1 (<1.2)`);
	}
	assert.deepEqual(failures, []);
});

test("HTML export colors are surfaces of their own palette", () => {
	const failures: string[] = [];
	for (const [file, theme] of themes) {
		const surfaces = ["void", ...Object.keys(theme.colors).filter((role) => role.endsWith("Bg"))].map((role) => resolveColor(theme, role));
		for (const [key, value] of Object.entries(theme.export)) {
			if (!surfaces.includes(value)) failures.push(`${file}: export ${key} ${value} matches no surface`);
		}
	}
	assert.deepEqual(failures, []);
});

test("every palette variable is used", () => {
	const failures: string[] = [];
	for (const [file, theme] of themes) {
		const used = new Set<string | number>([...Object.values(theme.colors), ...Object.values(theme.vars ?? {})]);
		// No role names the page color; the HTML export and the terminal tint use it.
		assert.equal(resolveColor(theme, "void"), theme.export.pageBg, `${file}: void is the page color`);
		const unused = Object.keys(theme.vars ?? {}).filter((name) => name !== "void" && !used.has(name));
		if (unused.length > 0) failures.push(`${file}: ${unused.join(", ")}`);
	}
	assert.deepEqual(failures, []);
});

function deltaE(a: string, b: string): number {
	const lab = (hex: string): [number, number, number] => {
		const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
		const [r, g, bl] = rgb;
		const l = Math.cbrt(0.4122214708 * (r ?? 0) + 0.5363325363 * (g ?? 0) + 0.0514459929 * (bl ?? 0));
		const m = Math.cbrt(0.2119034982 * (r ?? 0) + 0.6806995451 * (g ?? 0) + 0.1073969566 * (bl ?? 0));
		const s = Math.cbrt(0.0883024619 * (r ?? 0) + 0.2817188376 * (g ?? 0) + 0.6299787005 * (bl ?? 0));
		return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
	};
	const x = lab(a), y = lab(b);
	return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
