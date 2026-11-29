import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, ExecResult } from "@earendil-works/pi-coding-agent";
import { createGitStatusReader } from "../src/git-status-reader.ts";

const result: ExecResult = { stdout: " M file\0", stderr: "", code: 0, killed: false, truncated: false };

test("Git reader uses bounded read-only Pi execution with literal cwd", async () => {
	const read = createGitStatusReader(async (cmd, args, options) => {
		assert.equal(cmd, "git");
		assert.deepEqual(args, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"]);
		assert.equal(options?.cwd, "D:\\a folder\\repo");
		assert.equal(options?.timeout, 1500);
		assert.equal(options?.maxBuffer, 1024 * 1024);
		assert.ok(options?.signal);
		return result;
	});
	assert.deepEqual(await read.read("D:\\a folder\\repo"), { staged: 0, modified: 1, untracked: 0, conflicted: 0 });
});

test("Git reader treats failed, killed and truncated output as unknown", async () => {
	for (const overrides of [{ code: 1 }, { killed: true }, { truncated: true }]) {
		const reader = createGitStatusReader(async () => ({ ...result, ...overrides }));
		assert.equal(await reader.read("repo"), undefined);
	}
	const reader = createGitStatusReader(async () => { throw new Error("missing git"); });
	assert.equal(await reader.read("repo"), undefined);
});

test("Git reader cancellation aborts in-flight work and discards late success", async () => {
	let finish!: (result: ExecResult) => void;
	let signal: AbortSignal | undefined;
	const exec: ExtensionAPI["exec"] = async (_cmd, _args, options) => {
		signal = options?.signal;
		return new Promise(resolve => { finish = resolve; });
	};
	const reader = createGitStatusReader(exec);
	const pending = reader.read("repo");
	reader.cancel();
	assert.equal(signal?.aborted, true);
	finish(result);
	assert.equal(await pending, undefined);
});
