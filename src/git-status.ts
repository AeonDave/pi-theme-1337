/** Counts from one `git status --porcelain=v1 -z` snapshot. */
export interface GitStatus {
	/** Tracked paths whose index differs from HEAD. */
	readonly staged: number;
	/** Tracked paths whose worktree differs from the index. */
	readonly modified: number;
	/** Untracked paths. */
	readonly untracked: number;
	/** Unmerged paths, counted separately from staged and modified. */
	readonly conflicted: number;
}

const STATUS_COLUMNS = new Set([" ", "M", "T", "A", "D", "R", "C", "U"]);
const CONFLICT_CODES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/**
 * Parse Git's NUL-delimited porcelain-v1 status without retaining or exposing
 * paths. A missing final NUL, malformed record, or truncated rename source is
 * unknown (`undefined`), never a clean tree.
 */
export function parseGitStatusPorcelain(output: unknown): GitStatus | undefined {
	if (typeof output !== "string") return undefined;
	if (output === "") return { staged: 0, modified: 0, untracked: 0, conflicted: 0 };
	if (!output.endsWith("\0")) return undefined;

	const records = output.slice(0, -1).split("\0");
	if (records.length === 0 || records.some((record) => record.length === 0)) return undefined;

	let staged = 0;
	let modified = 0;
	let untracked = 0;
	let conflicted = 0;

	for (let index = 0; index < records.length; index++) {
		const record = records[index];
		if (record === undefined || record.length < 4 || record[2] !== " ") return undefined;

		const x = record[0];
		const y = record[1];
		const pair = `${x}${y}`;
		if (pair === "  ") return undefined;
		if (pair === "??") {
			untracked++;
			continue;
		}
		// `!!` is a valid porcelain-v1 ignored entry, though the requested
		// command does not include ignored paths. It contributes no dirty count.
		if (pair === "!!") continue;
		if (x === undefined || y === undefined || !STATUS_COLUMNS.has(x) || !STATUS_COLUMNS.has(y)) return undefined;

		// Porcelain-v1 has seven defined unmerged pairs, including AA and DD.
		// Other U combinations are malformed rather than ordinary changes.
		if (CONFLICT_CODES.has(pair)) {
			conflicted++;
		} else if (x === "U" || y === "U") {
			return undefined;
		} else {
			if (x !== " ") staged++;
			if (y !== " ") modified++;
		}

		// Under `-z`, a rename/copy has a second NUL field for the source path.
		// Its content is intentionally discarded; filenames never leave here.
		if (x === "R" || x === "C" || y === "R" || y === "C") {
			index++;
			const source = records[index];
			if (source === undefined || source.length === 0) return undefined;
		}
	}

	return { staged, modified, untracked, conflicted };
}
