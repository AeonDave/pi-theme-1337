import { type GitStatus } from "./git-status.ts";

export const DEFAULT_GIT_STATUS_TTL_MS = 1_000;

export type GitStatusReader = (cwd: string) => Promise<GitStatus | undefined>;
export type GitStatusNotifier = (cwd: string, status: GitStatus | undefined) => void;

export interface GitStatusCacheOptions {
	readonly read: GitStatusReader;
	readonly notify?: GitStatusNotifier;
	readonly now?: () => number;
	readonly ttlMs?: number;
}

export interface GitStatusRequestOptions {
	/** Skip the TTL; if a read is active, queue exactly one coalesced follow-up. */
	readonly force?: boolean;
}

export interface GitStatusCache {
	/** Return the last accepted snapshot, even when it is stale. */
	get(cwd: string): GitStatus | undefined;
	/** Read when missing or stale; concurrent requests for a cwd share work. */
	request(cwd: string, options?: GitStatusRequestOptions): Promise<GitStatus | undefined>;
	/** Drop cached values and ignore all reads already in flight; service remains usable. */
	reset(): void;
	/** Permanently stop the service, clear values, and ignore late reads. */
	dispose(): void;
}

interface CacheEntry {
	value: GitStatus | undefined;
	hasValue: boolean;
	updatedAt: number;
	inFlight: Promise<GitStatus | undefined> | undefined;
	forceQueued: boolean;
	forceFollowup: Promise<GitStatus | undefined> | undefined;
	resolveForceFollowup: ((value: GitStatus | undefined) => void) | undefined;
}

function emptyEntry(): CacheEntry {
	return {
		value: undefined,
		hasValue: false,
		updatedAt: 0,
		inFlight: undefined,
		forceQueued: false,
		forceFollowup: undefined,
		resolveForceFollowup: undefined,
	};
}

function copyStatus(value: unknown): GitStatus | undefined {
	try {
		if (typeof value !== "object" || value === null) return undefined;
		const candidate = value as Partial<Record<keyof GitStatus, unknown>>;
		const counts = [candidate.staged, candidate.modified, candidate.untracked, candidate.conflicted];
		if (!counts.every((count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0)) return undefined;
		return {
			staged: candidate.staged as number,
			modified: candidate.modified as number,
			untracked: candidate.untracked as number,
			conflicted: candidate.conflicted as number,
		};
	} catch {
		return undefined;
	}
}

function sameStatus(left: GitStatus | undefined, right: GitStatus | undefined): boolean {
	return left === undefined || right === undefined
		? left === right
		: left.staged === right.staged && left.modified === right.modified &&
			left.untracked === right.untracked && left.conflicted === right.conflicted;
}

/**
 * Small event-driven cache for read-only Git status. It starts no timers and
 * imports no Pi runtime; callers decide when to request and when to repaint.
 */
export function createGitStatusCache(options: GitStatusCacheOptions): GitStatusCache {
	const ttlMs = Number.isFinite(options.ttlMs) && (options.ttlMs ?? 0) >= 0
		? options.ttlMs ?? DEFAULT_GIT_STATUS_TTL_MS
		: DEFAULT_GIT_STATUS_TTL_MS;
	const now = options.now ?? Date.now;
	const entries = new Map<string, CacheEntry>();
	let generation = 0;
	let disposed = false;

	const current = (cwd: string, entry: CacheEntry, readGeneration: number): boolean =>
		!disposed && generation === readGeneration && entries.get(cwd) === entry;

	const notify = (cwd: string, status: GitStatus | undefined): void => {
		try {
			options.notify?.(cwd, status === undefined ? undefined : { ...status });
		} catch {
			// A repaint callback must never break cache completion.
		}
	};

	const startRead = (cwd: string, entry: CacheEntry): Promise<GitStatus | undefined> => {
		const readGeneration = generation;
		const operation = Promise.resolve()
			.then(() => current(cwd, entry, readGeneration) ? options.read(cwd) : undefined)
			.catch(() => undefined)
			.then((raw) => {
				if (!current(cwd, entry, readGeneration)) return undefined;
				const value = copyStatus(raw);
				const changed = !sameStatus(entry.value, value);
				entry.value = value;
				entry.hasValue = true;
				try {
					entry.updatedAt = now();
				} catch {
					entry.updatedAt = Number.NaN;
				}
				if (changed) notify(cwd, value);
				if (!current(cwd, entry, readGeneration)) return undefined;
				return value === undefined ? undefined : { ...value };
			});

		entry.inFlight = operation;
		void operation.then(() => {
			if (!current(cwd, entry, readGeneration) || entry.inFlight !== operation) return;
			entry.inFlight = undefined;
			if (!entry.forceQueued) return;

			entry.forceQueued = false;
			const resolveFollowup = entry.resolveForceFollowup;
			entry.resolveForceFollowup = undefined;
			entry.forceFollowup = undefined;
			// Start before releasing forced callers so requests in the same turn
			// coalesce against this follow-up instead of missing the refresh.
			void startRead(cwd, entry).then((result) => resolveFollowup?.(result));
		});
		return operation;
	};

	const invalidate = (): void => {
		generation++;
		for (const entry of entries.values()) {
			entry.resolveForceFollowup?.(undefined);
			entry.resolveForceFollowup = undefined;
			entry.forceFollowup = undefined;
			entry.forceQueued = false;
		}
		entries.clear();
	};

	return {
		get(cwd) {
			if (disposed) return undefined;
			const value = entries.get(cwd)?.value;
			return value === undefined ? undefined : { ...value };
		},
		request(cwd, requestOptions = {}) {
			if (disposed) return Promise.resolve(undefined);
			let entry = entries.get(cwd);
			if (entry === undefined) {
				entry = emptyEntry();
				entries.set(cwd, entry);
			}

			const force = requestOptions.force === true;
			if (entry.inFlight !== undefined) {
				if (!force) return entry.inFlight;
				if (entry.forceFollowup !== undefined) return entry.forceFollowup;

				entry.forceQueued = true;
				entry.forceFollowup = new Promise((resolve) => {
					entry!.resolveForceFollowup = resolve;
				});
				return entry.forceFollowup;
			}

			if (!force && entry.hasValue) {
				let age = Number.NaN;
				try {
					age = now() - entry.updatedAt;
				} catch {
					// A broken injected clock makes the entry stale, never fresh.
				}
				if (Number.isFinite(age) && age >= 0 && age < ttlMs) {
					return Promise.resolve(entry.value === undefined ? undefined : { ...entry.value });
				}
			}
			return startRead(cwd, entry);
		},
		reset() {
			if (!disposed) invalidate();
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			invalidate();
		},
	};
}
