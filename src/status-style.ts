/** Status row styles and foreground roles for Git change counts. */
import type { GitStatus } from "./git-status.ts";

export type StatusStyle = "segmented" | "classic";
export type StatusBadgeTone = "staged" | "modified" | "untracked" | "conflicted";

interface GitStatusBadge {
	text: string;
	tone: StatusBadgeTone;
}

/** Compact whole-count badges, ordered by the usual Git index/worktree states. */
export function gitStatusBadges(status: GitStatus | undefined): GitStatusBadge[] {
	if (!status) return [];
	const badges: GitStatusBadge[] = [];
	for (const [key, prefix, tone] of [
		["staged", "+", "staged"],
		["modified", "~", "modified"],
		["untracked", "?", "untracked"],
		["conflicted", "!", "conflicted"],
	] as const) {
		const value = status[key];
		if (Number.isSafeInteger(value) && value > 0) badges.push({ text: `${prefix}${value}`, tone });
	}
	return badges;
}
