import assert from "node:assert/strict";
import { test } from "node:test";
import { gitStatusBadges } from "../src/status-style.ts";

test("Git badges are concise, whole, ordered, and ignore zero or malformed counts", () => {
	assert.deepEqual(gitStatusBadges({ staged: 2, modified: 3, untracked: 1, conflicted: 4 }), [
		{ text: "+2", tone: "staged" },
		{ text: "~3", tone: "modified" },
		{ text: "?1", tone: "untracked" },
		{ text: "!4", tone: "conflicted" },
	]);
	assert.deepEqual(gitStatusBadges({ staged: 0, modified: -1, untracked: Number.NaN, conflicted: 1.2 }), []);
	assert.deepEqual(gitStatusBadges(undefined), []);
});
