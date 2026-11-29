import assert from "node:assert/strict";
import { test } from "node:test";
import { DRAFT_TOKEN_THRESHOLD, formatDraftMeter } from "../src/draft.ts";

test("draft meter stays hidden below its useful threshold and marks estimates", () => {
	assert.equal(DRAFT_TOKEN_THRESHOLD, 256);
	assert.equal(formatDraftMeter(255), "");
	assert.equal(formatDraftMeter(256), "~256 tok");
	assert.equal(formatDraftMeter(1200), "~1.2k tok");
	assert.equal(formatDraftMeter(1_250_000), "~1.3M tok");
	assert.equal(formatDraftMeter(Number.NaN), "");
	assert.equal(formatDraftMeter(Number.POSITIVE_INFINITY), "");
});
