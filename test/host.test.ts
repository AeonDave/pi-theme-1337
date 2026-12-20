import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { BUNDLED_THEMES } from "../src/config.ts";

const packageJson = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")) as {
	devDependencies: { "@earendil-works/pi-coding-agent": string };
};
const hostVersion = packageJson.devDependencies["@earendil-works/pi-coding-agent"];

test(`Pi ${hostVersion} loads the package and all palettes through its real resource loader`, async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi1337-host-"));
	// Toggles decide which handlers exist: the developer's own config must not.
	const keys = ["PI_1337_STATE_DIR", "PI_1337_DISABLE", "PI_1337_TITLE", "PI_1337_SUMMARY"];
	const saved = keys.map(key => process.env[key]);
	for (const key of keys) delete process.env[key];
	process.env.PI_1337_STATE_DIR = dir;
	try {
		const loader = new DefaultResourceLoader({
			cwd: dir,
			agentDir: join(dir, "agent"),
			settingsManager: SettingsManager.inMemory({ packages: [resolve(import.meta.dirname, "..")] }),
			disabledBuiltinExtensions: ["mcp"],
			noSkills: true,
			noPromptTemplates: true,
			noContextFiles: true,
		});
		await loader.reload();
		const loaded = loader.getExtensions();
		assert.deepEqual(loaded.errors, []);
		assert.equal(loaded.extensions.length, 1);
		const extension = loaded.extensions[0];
		assert.ok(extension);
		assert.deepEqual([...(extension.markdownTransformer?.messageTypes ?? [])].sort(), ["assistant", "user"]);
		const command = extension.commands.get("theme-1337");
		assert.ok(command?.getArgumentCompletions);
		assert.deepEqual((await command.getArgumentCompletions("set"))?.map(item => item.value), ["settings"]);
		assert.deepEqual((await command.getArgumentCompletions("q"))?.map(item => item.value), ["quota"]);
		for (const event of ["agent_settled", "ui_prompt_start", "ui_prompt_end", "session_compact_failed", "tool_execution_start", "tool_execution_end", "message_start", "message_update", "message_end", "turn_end", "input", "session_info_changed"]) {
			assert.ok(extension.handlers.has(event), `missing Pi ${hostVersion} handler: ${event}`);
		}
		const themes = loader.getThemes();
		assert.deepEqual(themes.diagnostics, []);
		assert.deepEqual(themes.themes.map((theme) => theme.name).sort(), [...BUNDLED_THEMES].sort());
	} finally {
		keys.forEach((key, i) => saved[i] === undefined ? delete process.env[key] : process.env[key] = saved[i]);
		rmSync(dir, { recursive: true, force: true });
	}
});
