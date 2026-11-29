import assert from "node:assert/strict";
import { test } from "node:test";
import { createGitStatusCache } from "../src/git-status-cache.ts";
import { parseGitStatusPorcelain, type GitStatus } from "../src/git-status.ts";

const counts = (staged = 0, modified = 0, untracked = 0, conflicted = 0): GitStatus =>
	({ staged, modified, untracked, conflicted });

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => { resolve = done; });
	return { promise, resolve };
}

test("porcelain parser returns clean counts for empty output and counts status columns", () => {
	assert.deepEqual(parseGitStatusPorcelain(""), counts());
	assert.deepEqual(parseGitStatusPorcelain("M  staged.txt\0 M modified.txt\0MM both.txt\0?? new.txt\0"), counts(2, 2, 1));
});

test("porcelain parser counts conflicts separately and consumes rename source records", () => {
	const output = [
		"R  renamed destination.txt\0old source.txt\0",
		"C  copied destination.txt\0copied source.txt\0",
		"UU merge.txt\0",
		"AA add-add.txt\0",
		"?? untracked.txt\0",
	].join("");
	assert.deepEqual(parseGitStatusPorcelain(output), counts(2, 0, 1, 2));
});

test("porcelain parser accepts unusual filenames without returning them", () => {
	const result = parseGitStatusPorcelain(" M \tname\nwith newline\0R  destination\0source\nname\0");
	assert.deepEqual(result, counts(1, 1));
	assert.equal(JSON.stringify(result).includes("name"), false);
});

test("porcelain parser treats malformed and truncated output as unknown", () => {
	for (const output of [
		undefined,
		42,
		"M  missing-final-nul",
		"R  destination\0",
		"R  destination\0\0 M later\0",
		"M  path\0\0",
		"M  \0",
		"   clean-but-impossible.txt\0",
		"?M odd-status\0",
		" U invalid-conflict\0",
	]) {
		assert.equal(parseGitStatusPorcelain(output), undefined, `expected unknown for ${String(output)}`);
	}
});

test("cache coalesces concurrent requests and returns copied cached snapshots", async () => {
	const readResult = deferred<GitStatus | undefined>();
	let reads = 0;
	const cache = createGitStatusCache({ read: () => { reads++; return readResult.promise; } });
	const first = cache.request("repo");
	const second = cache.request("repo");
	await Promise.resolve();
	assert.equal(reads, 1);
	readResult.resolve(counts(1, 2));
	assert.deepEqual(await first, counts(1, 2));
	assert.deepEqual(await second, counts(1, 2));

	const snapshot = cache.get("repo");
	assert.deepEqual(snapshot, counts(1, 2));
	if (snapshot !== undefined) (snapshot as { staged: number }).staged = 99;
	assert.deepEqual(cache.get("repo"), counts(1, 2));
});

test("cache keeps out-of-order cwd results isolated", async () => {
	const pending = new Map<string, ReturnType<typeof deferred<GitStatus | undefined>>>();
	const cache = createGitStatusCache({
		read: (cwd) => {
			const result = deferred<GitStatus | undefined>();
			pending.set(cwd, result);
			return result.promise;
		},
	});
	const oldCwd = cache.request("old");
	const currentCwd = cache.request("current");
	await Promise.resolve();
	pending.get("current")?.resolve(counts(0, 3));
	assert.deepEqual(await currentCwd, counts(0, 3));
	pending.get("old")?.resolve(counts(4));
	assert.deepEqual(await oldCwd, counts(4));
	assert.deepEqual(cache.get("current"), counts(0, 3));
	assert.deepEqual(cache.get("old"), counts(4));
});

test("cache honors TTL, refreshes stale values, and expires unknown failures", async () => {
	let now = 100;
	let reads = 0;
	const cache = createGitStatusCache({
		now: () => now,
		ttlMs: 50,
		read: async () => {
			reads++;
			if (reads === 1) return counts(1);
			if (reads === 2) throw new Error("git failed");
			return counts(0, 2);
		},
	});
	assert.deepEqual(await cache.request("repo"), counts(1));
	assert.deepEqual(await cache.request("repo"), counts(1));
	assert.equal(reads, 1);

	now += 50;
	assert.equal(await cache.request("repo"), undefined);
	assert.equal(cache.get("repo"), undefined);
	assert.equal(await cache.request("repo"), undefined, "a recent unknown result is still within the TTL");
	assert.equal(reads, 2);

	now += 50;
	assert.deepEqual(await cache.request("repo"), counts(0, 2));
	assert.equal(reads, 3);
});

test("forced refreshes during a read coalesce into exactly one follow-up", async () => {
	const firstRead = deferred<GitStatus | undefined>();
	const secondRead = deferred<GitStatus | undefined>();
	let reads = 0;
	const cache = createGitStatusCache({
		read: () => {
			reads++;
			return reads === 1 ? firstRead.promise : secondRead.promise;
		},
	});
	const first = cache.request("repo");
	const forcedA = cache.request("repo", { force: true });
	const forcedB = cache.request("repo", { force: true });
	await Promise.resolve();
	assert.equal(reads, 1);

	firstRead.resolve(counts(1));
	assert.deepEqual(await first, counts(1));
	await Promise.resolve();
	assert.equal(reads, 2);
	assert.equal(cache.get("repo")?.staged, 1, "the last accepted snapshot stays readable during refresh");

	secondRead.resolve(counts(2));
	assert.deepEqual(await forcedA, counts(2));
	assert.deepEqual(await forcedB, counts(2));
	assert.deepEqual(cache.get("repo"), counts(2));
});

test("reset ignores in-flight reads, releases forced waiters, and permits new requests", async () => {
	const oldRead = deferred<GitStatus | undefined>();
	let reads = 0;
	const notifications: Array<GitStatus | undefined> = [];
	const cache = createGitStatusCache({
		read: () => (++reads === 1 ? oldRead.promise : Promise.resolve(counts(7))),
		notify: (_cwd, status) => notifications.push(status),
	});
	const old = cache.request("repo");
	const forced = cache.request("repo", { force: true });
	await Promise.resolve();
	cache.reset();
	assert.equal(await forced, undefined);
	oldRead.resolve(counts(1));
	assert.equal(await old, undefined);
	assert.equal(cache.get("repo"), undefined);
	assert.deepEqual(notifications, []);
	assert.deepEqual(await cache.request("repo"), counts(7));
	assert.equal(reads, 2);
});

test("reset and dispose before the read microtask starts prevent starting work", async () => {
	let reads = 0;
	const cache = createGitStatusCache({ read: async () => { reads++; return counts(1); } });
	const beforeReset = cache.request("reset-before-start");
	cache.reset();
	assert.equal(await beforeReset, undefined);

	const beforeDispose = cache.request("dispose-before-start");
	cache.dispose();
	assert.equal(await beforeDispose, undefined);
	assert.equal(reads, 0);
});

test("dispose clears state, ignores late reads, and rejects future work", async () => {
	const pendingRead = deferred<GitStatus | undefined>();
	let reads = 0;
	const notifications: Array<GitStatus | undefined> = [];
	const cache = createGitStatusCache({
		read: () => { reads++; return pendingRead.promise; },
		notify: (_cwd, status) => notifications.push(status),
	});
	const pending = cache.request("repo");
	await Promise.resolve();
	cache.dispose();
	pendingRead.resolve(counts(1));
	assert.equal(await pending, undefined);
	assert.equal(await cache.request("repo", { force: true }), undefined);
	assert.equal(cache.get("repo"), undefined);
	assert.equal(reads, 1);
	assert.deepEqual(notifications, []);
});

test("read failures clear stale values and notify unknown without throwing", async () => {
	let reads = 0;
	const notifications: Array<GitStatus | undefined> = [];
	const cache = createGitStatusCache({
		read: async () => {
			reads++;
			if (reads === 1) return counts(1);
			throw new Error("read rejected");
		},
		notify: (_cwd, status) => { notifications.push(status); if (status === undefined) throw new Error("ignored repaint failure"); },
	});
	assert.deepEqual(await cache.request("repo"), counts(1));
	assert.equal(await cache.request("repo", { force: true }), undefined);
	assert.equal(cache.get("repo"), undefined);
	assert.equal(notifications.length, 2);
	assert.equal(notifications[1], undefined);
});

test("notifications fire only when the accepted status snapshot changes", async () => {
	const reads: Array<GitStatus | undefined> = [undefined, undefined, counts(), counts(), undefined];
	const notifications: Array<GitStatus | undefined> = [];
	const cache = createGitStatusCache({
		read: async () => reads.shift(),
		notify: (_cwd, status) => notifications.push(status),
	});
	assert.equal(await cache.request("repo"), undefined);
	assert.deepEqual(notifications, [], "unknown remains unknown after the first failed probe");
	assert.equal(await cache.request("repo", { force: true }), undefined);
	assert.deepEqual(notifications, []);
	assert.deepEqual(await cache.request("repo", { force: true }), counts());
	assert.deepEqual(notifications, [counts()], "clean status is known even though it has no badges");
	assert.deepEqual(await cache.request("repo", { force: true }), counts());
	assert.deepEqual(notifications, [counts()], "an identical snapshot does not request another repaint");
	assert.equal(await cache.request("repo", { force: true }), undefined);
	assert.deepEqual(notifications, [counts(), undefined], "known status cleared to unknown repaints");
});
