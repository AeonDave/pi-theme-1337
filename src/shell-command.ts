/**
 * What a shell command's text says about its row, for display only: the folder a
 * leading `cd` moves to, and whether an exit code 1 just means "no matches".
 * Pure. Anything but the plain form is left as written: a wrong reading is worse
 * than none.
 */

import { recordOf } from "./format.ts";

/** Characters inspected. A longer folder or search is not the plain form. */
const SCAN = 4096;

/** `cd <one word>` ended by `&&`, `;` or a newline, with a command after it. */
const CD = /^\s*cd[ \t]+(?!-)((?:"[^"]*"|'[^']*'|\\.|[^\s;&|"'\\])+)[ \t]*(?:&&|;|\r?\n)\s*(?=[^\s#])/;

/** The folder of a leading `cd`, unquoted, and the command it prepares. */
export function splitCd(command: string): { dir: string; rest: string } | undefined {
	const match = CD.exec(command.slice(0, SCAN));
	if (!match) return undefined;
	return { dir: match[1].replace(/^(["'])([^"']*)\1$/, "$2"), rest: command.slice(match[0].length) };
}

/**
 * One `rg` or `grep` call and nothing else that could own the exit code: no
 * pipe, list, substitution or output redirect outside quotes.
 */
const SEARCH = /^\s*(?:rg|[ef]?grep)(?:[ \t]+(?:2>\/dev\/null|2>&1|(?:"(?:[^"\\]|\\[^])*"|'[^']*'|\\.|[^\s;&|<>()`"'\\])+))+\s*$/;

/** Pi's bash result for a command that printed nothing and exited 1. */
const SILENT_EXIT_1 = "(no output)\n\nCommand exited with code 1";

/**
 * Both searchers exit 1, in silence, when no line matched, and 2 on an error.
 * Pi reports any non-zero exit as a failed call; this one is an answer.
 */
export function foundNothing(command: string | undefined, result: unknown): boolean {
	const { content } = recordOf(result);
	if (!command || !Array.isArray(content) || content.length !== 1 || recordOf(content[0]).text !== SILENT_EXIT_1) return false;
	const search = splitCd(command)?.rest ?? command;
	return search.length <= SCAN && SEARCH.test(search);
}
