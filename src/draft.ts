/** Minimum useful size before a draft meter takes the workspace slot. */
export const DRAFT_TOKEN_THRESHOLD = 256;

/** A compact meter label, or an empty string when it would be noise. */
export function formatDraftMeter(tokens: number): string {
	if (!Number.isFinite(tokens) || tokens < DRAFT_TOKEN_THRESHOLD) return "";
	const count = tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M`
		: tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(Math.ceil(tokens));
	return `~${count} tok`;
}
