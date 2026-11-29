import assert from "node:assert/strict";
import { test } from "node:test";
import { createHeaderController } from "../src/header-controller.ts";

type TestTheme = {
	name?: string;
	fg: (role: string, text: string) => string;
};
type TestHeader = {
	render(width: number): string[];
	invalidate(): void;
	dispose(): void;
};
type TestFactory = (_tui: unknown, theme: TestTheme) => TestHeader;

function harness() {
	let installed: TestFactory | undefined;
	let active: TestHeader | undefined;
	const ui = {
		theme: { name: "1337-ice", fg: (_role: string, text: string) => text },
		setHeader(factory: TestFactory | undefined) {
			active?.dispose();
			installed = factory;
			active = factory?.({}, ui.theme);
		},
	};
	return {
		ui,
		get active() { return active; },
		get installed() { return installed; },
		replaceWithOtherHeader() {
			ui.setHeader((_tui, _theme) => ({ render: () => ["other header"], invalidate() {}, dispose() {} }));
		},
	};
}

test("controller renders from the live theme and cwd and owns disposal", () => {
	const host = harness();
	let cwd = "/workspace/one";
	const ctx = { ui: host.ui, get cwd() { return cwd; } } as never;
	const controller = createHeaderController();
	controller.install(ctx);
	assert.ok(host.active);
	assert.ok(host.active!.render(80)[0].includes("ICE"));
	host.ui.theme = { name: "1337-magma", fg: (_role, text) => text };
	assert.ok(host.active!.render(80)[0].includes("MAGMA"));
	cwd = "/workspace/two";
	assert.ok(host.active!.render(80)[0].includes("two"));
	controller.clear();
	assert.equal(host.active, undefined);
	assert.equal(host.installed, undefined);
});

test("clear does not remove a later extension's header", () => {
	const host = harness();
	const controller = createHeaderController();
	controller.install({ ui: host.ui, cwd: "/repo" } as never);
	assert.ok(host.active);
	host.replaceWithOtherHeader();
	assert.deepEqual(host.active?.render(80), ["other header"]);
	controller.clear();
	assert.deepEqual(host.active?.render(80), ["other header"]);
});

test("generation ownership ignores an old component's late dispose", () => {
	const host = harness();
	const controller = createHeaderController();
	controller.install({ ui: host.ui, cwd: "/repo" } as never);
	const old = host.active!;
	controller.install({ ui: host.ui, cwd: "/repo/new" } as never);
	const current = host.active!;
	old.dispose();
	controller.clear();
	assert.equal(host.active, undefined);
	assert.notEqual(current, old);
});
