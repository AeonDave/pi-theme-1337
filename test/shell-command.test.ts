import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createBashTool } from "@earendil-works/pi-coding-agent";
import { foundNothing, splitCd } from "../src/shell-command.ts";

const silent = { content: [{ type: "text", text: "(no output)\n\nCommand exited with code 1" }] };

test("a leading cd is split from the command it prepares", () => {
	for (const [command, dir, rest] of [
		["cd /repo && npm test", "/repo", "npm test"],
		["cd packages/web; npm test", "packages/web", "npm test"],
		["  cd web&&npm test", "web", "npm test"],
		["cd D:/Sources/app\nnpm test\nnpm run lint", "D:/Sources/app", "npm test\nnpm run lint"],
		["cd \"C:\\my repo\"; npm run build", "C:\\my repo", "npm run build"],
		["cd 'my repo' && ls", "my repo", "ls"],
		["cd my\\ repo && ls", "my\\ repo", "ls"],
		["cd \"$HOME\"/x && ls", "\"$HOME\"/x", "ls"],
		["cd a && cd b && ls", "a", "cd b && ls"],
		["cd web && make || echo failed", "web", "make || echo failed"],
		["cd a&&b; c", "a", "b; c"], // at its own operator, never past it
	] as const) assert.deepEqual(splitCd(command), { dir, rest }, command);
});

test("anything that is not plainly cd-then-command stays as written", () => {
	for (const command of [
		"", "cd", "cd /repo", "cd /repo &&", "cd /repo && # later", "cd\nweb; ls", "cd - && ls", "cd -P web && ls",
		"cd web & ls", "cd web | cat; ls", "cd web || exit 1; ls", "cd a b && ls", "cd $(git rev-parse --show-toplevel) && ls",
		"cd \"web && ls", "(cd web && ls)", "cdx web && ls", "echo cd web && ls", `cd ${"x".repeat(1_000_000)} && ls`,
	]) assert.equal(splitCd(command), undefined, command.slice(0, 60));
});

test("Pi's own bash tool reports an empty search in the form recognized here", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi1337-shell-"));
	try {
		writeFileSync(join(dir, "a.txt"), "one\n");
		const run = (command: string) => createBashTool(dir).execute("1", { command });
		assert.equal(foundNothing("grep two a.txt", await run("grep two a.txt")), true);
		assert.equal(foundNothing("grep one a.txt", await run("grep one a.txt")), false, "it found something");
		assert.equal(foundNothing("grep two missing.txt", await run("grep two missing.txt")), false, "a missing file is an error");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("one plain rg or grep that exits 1 in silence found nothing", () => {
	for (const command of [
		"rg legacyFlag", "rg -n 'a|b; c' src", "grep -rn \"x && \\\"y\\\"\" src lib", "rg foo\\ bar src", "egrep x a.txt", "fgrep x a.txt\n",
		"rg foo src 2>/dev/null", "rg foo src 2>&1", "cd web && rg foo", "cd web\ngrep foo a.txt", "rg $PATTERN -g '*.{ts,js}'",
	]) assert.equal(foundNothing(command, silent), true, command);
});

test("a search stays a failure when it is not alone, not silent or not exit 1", () => {
	for (const command of [
		"rg", "rg foo | head", "rg foo && npm test", "rg foo; false", "npm test\nrg foo", "rg foo\nfalse", "rg foo $(false)", "rg foo `false`",
		"rg foo > out.txt", "rg foo < in.txt", "rg foo &", "! rg foo", "(rg foo)", "rg 'foo", "rgx foo", "ls grep foo", "npm test", "test -f x",
		`rg ${"x".repeat(1_000_000)}`,
	]) assert.equal(foundNothing(command, silent), false, command.slice(0, 60));
	const text = (value: string) => ({ content: [{ type: "text", text: value }] });
	for (const result of [
		text("(no output)\n\nCommand exited with code 2"), text("Command exited with code 1"), text("0\n\nCommand exited with code 1"),
		text("rg: bad pattern\n\nCommand exited with code 1"), text("(no output)"), text(""), {}, undefined, null, { content: "x" }, { content: [] },
		{ content: [...silent.content, ...silent.content] }, { content: [{ type: "image" }] },
	]) assert.equal(foundNothing("rg foo", result), false, JSON.stringify(result));
	assert.equal(foundNothing(undefined, silent), false);
});
