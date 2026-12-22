/**
 * What a shell command's text says about its row, for display only: the folder a
 * leading `cd` moves to, and whether an exit code 1 just means "no matches".
 * Pure. The patterns accept only text they read exactly as bash does; anything
 * else (comments, substitutions, $'…') is left as written: a wrong reading is
 * worse than none.
 */

import { recordOf } from "./format.ts";

/** Characters inspected. A longer folder or command is not the plain form. */
const SCAN = 4096;

/** "…" that runs nothing: \x60 is a backtick, and no expansion but $NAME and ${NAME}. */
const DOUBLE = String.raw`"(?:[^"\\\x60$]|\\[^\r\n]|\$(?![({[])|\$\{\w+\})*"`;
/** Quoted text. A backslash before a line end joins lines instead, so it is not here. */
const QUOTED = String.raw`${DOUBLE}|'[^']*'|\\[^\r\n]`;
/** `$NAME`, `${NAME}` or a literal `$`, as written; any other expansion can run something. */
const VARIABLE = String.raw`\$(?![({['"])|\$\{\w+\}`;

/** `cd <one word>`, its separator, and the start of the command after it. */
const CD = new RegExp(String.raw`^[ \t\n]*cd[ \t]+(?!#)((?:${QUOTED}|${VARIABLE}|[^\s;&|<>(){}*?[$"'\\\x60])+)[ \t]*(&&|;|\n)[ \t\n]*(?=[^\s#;&|])`);

/** Steps joined only by && and pipes: none of them runs once the first fails. */
const CHAIN = new RegExp(String.raw`^(?:${QUOTED}|${VARIABLE}|&&|&>|>&|>(?!&)|\|(?!\|)|(?<=[^\s&|<>])#|(?<=[ \t])\\\n|[^;&|>#()$"'\\\n\x60])*$`);

/**
 * The folder of a leading `cd`, unquoted, and the command after it. `sure` when
 * that command can only have run in the folder: after `;` or a newline, and for
 * a later `||` or `;` step, bash goes on where it was if the `cd` failed.
 */
export function splitCd(command: string): { dir: string; rest: string; sure: boolean } | undefined {
	const match = CD.exec(command.slice(0, SCAN));
	if (!match) return undefined;
	const dir = match[1].replace(/"((?:[^"\\]|\\[^])*)"|'([^']*)'|\\([^])/g, (_, double, single, escaped) =>
		double?.replace(/\\(["\\$\x60])/g, "$1") ?? single ?? escaped);
	if (/^-|[\r\n]/.test(dir)) return undefined; // an option, or no name for one row
	const rest = command.slice(match[0].length);
	return {
		dir,
		rest,
		sure: match[2] === "&&" && rest.length <= SCAN && CHAIN.test(rest.trimEnd()),
	};
}

/** Part of a search argument. WORD bars every start that could expand into an option. */
const PIECE = String.raw`${QUOTED}|\$(?=\s|$)|[^\s;&|<>()$"'\\\x60]`;
/**
 * Options in full, plain spelling. Those that invert or cap the match are left
 * out, since their silence says something else; `grep` also takes abbreviations,
 * so long options are listed rather than excluded. Those that narrow what is
 * searched (`-I`, `--include`) stay: their "no matches" is grep's own answer.
 */
const LONG = "(?:after|before)-context|case-sensitive|colou?r|column|context|exclude(?:-dir)?|(?:extended|perl|word)-regexp|" +
	"files-with-matches|fixed-strings|follow|hidden|i?glob|ignore-case|include|(?:no-)?line-number|multiline|no-(?:filename|heading|ignore|messages)|" +
	"only-matching|pcre2|quiet|recursive|regexp|smart-case|sort|text|type(?:-not)?|with-filename";
const OPTION = String.raw`--(?:(?:${LONG})(?:=(?:${PIECE})*)?)?|-(?!\w*[vLm])\w*`;
const WORD = String.raw`(?![-#{*?[]|\\-|""|''|"[-$]|'-)(?:${PIECE})+`;

/** One `rg` or `grep` call and nothing else that could own the exit code. */
const SEARCH = new RegExp(String.raw`^[ \t\n]*(?:rg|[ef]?grep)(?:[ \t]+(?:2>\/dev\/null|2>&1|${OPTION}|${WORD})(?=\s|$))+[ \t\n]*$`);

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
