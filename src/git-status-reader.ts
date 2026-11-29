/** Bounded Git I/O through Pi's public executor; parsing and caching live separately. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parseGitStatusPorcelain, type GitStatus } from "./git-status.ts";

export function createGitStatusReader(exec: ExtensionAPI["exec"]) {
	const pending = new Set<AbortController>();
	return {
		async read(cwd: string): Promise<GitStatus | undefined> {
			const controller = new AbortController();
			pending.add(controller);
			try {
				const result = await exec("git", ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"], {
					cwd, signal: controller.signal, timeout: 1500, maxBuffer: 1024 * 1024,
				});
				if (controller.signal.aborted || result.code !== 0 || result.killed || result.truncated) return undefined;
				return parseGitStatusPorcelain(result.stdout);
			} catch {
				return undefined; // missing Git, non-repository, timeout: no invented clean state
			} finally {
				pending.delete(controller);
			}
		},
		cancel(): void {
			for (const controller of pending) controller.abort();
			pending.clear();
		},
	};
}
