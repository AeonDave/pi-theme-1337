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
		["cd \"$HOME\"/x && ls", "$HOME/x", "ls"],
		["cd ${ROOT}/web && ls", "${ROOT}/web", "ls"],
		["cd it\\'s\\ here && ls", "it's here", "ls"],
		["cd web#1 && ls", "web#1", "ls"],
		["cd \"a\\\"b\"c && ls", "a\"bc", "ls"],
		["cd /repo && npm test", "/repo", "npm test"],
		["cd packages/web; npm test", "packages/web", "npm test"],
		["  cd web&&npm test", "web", "npm test"],
		["cd D:/Sources/app\nnpm test\nnpm run lint", "D:/Sources/app", "npm test\nnpm run lint"],
		["cd \"C:\\my repo\"; npm run build", "C:\\my repo", "npm run build"],
		["cd 'my repo' && ls", "my repo", "ls"],
		["cd my\\ repo && ls", "my repo", "ls"],
		["cd a && cd b && ls", "a", "cd b && ls"],
		["cd web && make || echo failed", "web", "make || echo failed"],
		["cd a&&b; c", "a", "b; c"], // at its own operator, never past it
	] as const) {
		const { sure: _sure, ...split } = splitCd(command)!;
		assert.deepEqual(split, { dir, rest }, command);
	}
});

test("a folder is sure only when nothing can run after a failed cd", () => {
	for (const command of [
		"cd web && npm test", "cd web && cd src && ls", "cd web && a | b && c", "cd web && a > out.txt 2>&1", "cd web && a &> out.txt && b",
		"cd web && rg 'a; b || c' \"d\\\"; e\"", "cd web && echo a#b", "cd web && npm test \\\n  --watch", "cd web && echo \\; x",
	]) assert.equal(splitCd(command)?.sure, true, command);
	for (const command of [
		"cd web; npm test", "cd web\nnpm test", "cd web && make; pwd", "cd web && false |\\\n| pwd", "cd web && echo $\\\n'a'", "cd web && make || pwd", "cd web && npm test\npwd", "cd web && serve & pwd",
		"cd web && a # don't\npwd # don't", "cd web && a \\\n# don't\npwd # don't", "cd web && echo $'\\''; pwd '", `cd web && echo ${"x".repeat(5000)}`,
	]) assert.equal(splitCd(command)?.sure, false, command.slice(0, 60));
});

test("anything that is not plainly cd-then-command stays as written", () => {
	for (const command of [
		"", "cd", "cd /repo", "cd /repo &&", "cd /repo && # later", "cd\nweb; ls", "cd - && ls", "cd -P web && ls",
		"cd web & ls", "cd web | cat; ls",
		"cd #note; echo hello", "cd >out.txt; ls", "cd web>out.txt && ls", "cd `pwd` && ls", "cd \"$(pwd)\" && ls", "cd $'a' && ls", "cd $[1+1] && ls", "cd {,web} && ls", "cd \"-P\" && ls", "cd \\-P && ls", "cd ''-P && ls", "cd web &&\r\nls", "cd web\r\nls", "cd w* && ls", "cd app/[id] && ls", "cd \"$[1+1]\" && ls", "cd (web) && ls", "cd \"${ pwd; }\" && ls",
		"cd we\\\nb && ls", "cd 'a\nb' && ls", "cd web || exit 1; ls", "cd a b && ls", "cd $(git rev-parse --show-toplevel) && ls",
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
		for (const script of ["grep -q one a.txt # don't stop\nfalse # don't hide", "grep -q one a.txt \\\n# don't stop\nfalse # don't hide", "grep '-v' one a.txt"]) {
			const result = await run(script);
			assert.match(JSON.stringify(result), /\(no output\).*exited with code 1/, script);
			assert.equal(foundNothing(script, result), false, `it matched: ${script}`);
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("one plain rg or grep that exits 1 in silence found nothing", () => {
	for (const command of [
		"rg legacyFlag", "rg -n 'a|b; c' src", "grep -rn \"x && \\\"y\\\"\" src lib", "rg foo\\ bar src", "egrep x a.txt", "fgrep x a.txt\n",
		"rg foo src 2>/dev/null", "rg foo src 2>&1", "cd web && rg foo", "cd web\ngrep foo a.txt", "rg foo -g '*.{ts,js}'", "grep -rIn foo .", "grep -rn --include='*.ts' --exclude-dir=dist x .", "rg --hidden --no-ignore --type ts foo", "rg --files-with-matches foo", "grep x src/*.ts", "rg --glob='*.ts' -A3 \"'use strict'\"", "rg 'a$' -- src", "rg \"^x$\" src", "rg x$ src",
	]) assert.equal(foundNothing(command, silent), true, command);
});

test("a search stays a failure when it is not alone, not silent or not exit 1", () => {
	for (const command of [
		"grep -q hit a.txt \\\n# don't stop\nfalse # don't hide", "grep x \\\n a.txt", "grep \"\\\n-v\" a.txt",
		"grep ?v x a.txt", "grep * a.txt", "grep [-]v x a.txt", "grep -m 0 x a.txt", "grep --max-count=0 x a.txt", "grep --ma=0 x a.txt", "grep --unknown x a.txt",
		"grep '-v' x a.txt", "grep \"-v\" x a.txt", "grep \\-v x a.txt", "grep ''-v x a.txt", "grep -n'v' x a.txt", "grep -\"v\" x a.txt", "grep --inv x a.txt",
		"grep $OPTS x a.txt", "grep \"$OPT\" x a.txt", "grep x a.txt$MORE", "grep {-v,x} a.txt", "rg \"$[1+1]\"",
		"grep -q hit a.txt # don't stop\nfalse # don't hide", "rg foo # note", "rg #foo", "rg $'\\'' x; false '", "rg \"$(false)\"", "rg \"`false`\"",
		"grep -v x a.txt", "grep -rnv x src", "grep -L x a.txt", "rg --files-without-match x", "rg --files nope", "grep --invert-match x a.txt",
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
