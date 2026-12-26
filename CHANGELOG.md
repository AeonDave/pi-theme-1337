# Changelog

## [0.12.0] - 2026-12-26

- Align with Pi 1.12.0.
- Click the path in a read, edit, write or list row to open the file, in terminals that support links. Pi's own rows do this; the compact rows had lost it.
- Recall earlier prompts with Up after `/resume`, `/reload` or turning the redesign back on. The framed editor used to start with an empty history.
- Leave a `light/dark` theme pair alone. Turning the redesign on used to replace it in Pi's settings for good. Name a palette inside the pair to use it, for example `light/1337-ice`.
- Show `powershell` calls like `bash` ones: the command in the title and in the status row, the timeout and the line count.
- Show which credits pay for a Radius model, `sub` or `payg`, in the quota's place and in `/theme-1337 quota`.
- Keep a failed call visible when a provider reuses the ID of an earlier read. Rows rebuilt after a compaction no longer show the count of files that are gone.
- Do not crash on a tool result whose text block has no text.
- Count files by their real path in the run summary and in folded rows: `src/../src/a.ts` is `src/a.ts`, and names that differ by a Unicode space stay apart.
- Copy a paragraph without an extra line break where it wraps at a non-breaking space.
- Add usage recorded between runs, such as Pi's cache warming, to the session cost.
- Tell apart colors that looked alike: the `max` thinking level, strings in code, success and added lines, and the success and error boxes. Thirteen palettes change slightly.
- Repaint the tint and avatar when you edit the active theme file.
- Ignore a misspelled `background` value instead of tinting the terminal. `PI_1337_DISABLE=off` now overrides `"disable": true`, and `~` in `PI_CODING_AGENT_DIR` is read as Pi reads it.
- Say which file could not be saved and why, and when `Alt+C` could not copy.

## [0.11.0] - 2026-12-23

- Show `no matches` when a single `rg` or `grep` shell command finds nothing, instead of a red failure. The run summary no longer counts it as failed. Real search errors stay red.
- Start shell rows at the command: `cd web && npm test` reads `npm test · in web`. Expand the row for the full command.
- Keep a backslash in Linux and macOS file names. `src\a.ts` and `src/a.ts` count as two files in the run summary.
- Copy nested lists, lists with blank lines between items and quotations without display wraps, also while a reply is still streaming.
- Draw code cards and sent prompts with less work: opening or resizing a long session costs about as much as in stock Pi, and finishing a reply no longer highlights `py`, `ts` and other short language names twice. Copy data is built when you copy, not stored for every message.

## [0.10.0] - 2026-12-22

- Restore clean mouse copies of code cards and sent prompts in Pi 1.11 fullscreen. Its new transcript layout made copies fall back to Pi's text, with borders and display wraps.
- Update the background of tool rows shown in Pi's own box when they succeed, fail or change palette. Pi 1.11 no longer checks it on every frame.
- Count `a.ts` and `@a.ts` as separate files in folded rows. Pi 1.11 no longer drops the leading `@`.
- Align the development SDK with Pi 1.11.0.
- Show a palette-aware Flow shortcut and optional live alert count in the bottom-right editor border when pi-persona-flow is attached. A left click asks Flow to open its shared dashboard without putting a URL in the frame or adding a row.
- Mark sent prompts with a single `>` in a rounded accent border. Reuse Pi's existing padding rows and keep the frame out of fullscreen text copies.
- Copy selected text from the unsent prompt in Pi fullscreen without the frame, centering spaces or display wraps. Preserve typed indentation and line breaks. `Alt+C` still copies the whole draft, expanding folded pastes.

## [0.9.0] - 2026-12-20

- Frame completed assistant code blocks with a language label and syntax colors. Keep Pi's incremental rendering while a reply streams.
- In Pi fullscreen, mouse selections can span prose and code without copying card borders, display wraps or common code indentation. Preserve relative indentation and tabs, including in CRLF Makefiles.
- Check Markdown rendering and fullscreen selection behavior at activation instead of requiring a specific Pi version. Keep both features native if either check fails.
- Add Geiger glow to Fallout and short chromatic glitches to both Cyberpunk palettes. Like Doom fire, they follow thinking effort and optional background work.
- Add motion effects to the other eleven bundled palettes, including a red scanner in Skynet and a scrolling diagnostic HUD with pixel plots in Skynet Dark. Background work speeds up their motion without adding rows.
- Add `/theme-1337 settings` to save a single **Dynamic effects** preference for all 15 palettes. Use `"dynamicEffects": false` or `PI_1337_DYNAMIC_EFFECTS=off` to hide the strips without disabling the spinner.
- Keep effects between above-editor widgets and the prompt. In fullscreen they shrink or disappear before displacing the frame, status or suggestions. Mouse clicks follow the visible height.

## [0.8.0] - 2026-12-16

- Add `1337-doom`, the fifteenth palette, with sand text on olive steel, rust-orange accents and animated fire above the prompt. Flames grow with thinking effort and fade to embers when the run ends. Use `PI_1337_DOOM_FIRE=off` or `"doomFire": false` to keep just the colors.
- Let pi-persona background tasks set the speed of the flames. The wind holds one direction until the last agent, monitor, timer or script finishes.
- Show used and remaining percentages with `/theme-1337 quota`, including windows hidden by a narrow frame. Direct ChatGPT sign-in points to usage settings when percentages are unavailable.
- Refresh the README with a compact Doom preview and a gallery of all 15 palettes.

## [0.7.0] - 2026-12-12

- Add Cosmic Dark (`1337-cosmic-dark`), a darker companion to Cosmos with a blue-black terminal tint, rose and cyan syntax and a pulsing gold star.
- Cover all 56 Pi color roles across the bundled palettes. Highlight the current search result, make the fullscreen scrollbar easier to track and distinguish `max` from `xhigh`. Improve Markdown, selection and syntax contrast on 256-color terminals.
- Keep filenames and read ranges visible when long paths overflow. Preserve the final autocomplete suggestion in narrow editors.
- Copy expanded pastes with `Alt+C` and show the correct shell prompt when a folded paste begins with `!` or `!!`.
- Align the development SDK with Pi 1.10.0 and update its affected dependencies.
- Use a neutral attachment count in compact `read` results. When previews are enabled and inline graphics may be unavailable, suggest `show_image` if it is active and the file has a supported local extension. Keep Pi's model vision warning in both views.
- Keep custom inline previews from downstream `read` renderers in the themed row when image previews are enabled.

## [0.6.0] - 2026-11-29

- Refresh the framed prompt and its draft estimate when Pi completes a unique Tab suggestion asynchronously. Restore mouse positioning after resizing through the bare editor layout.
- Brighten the shared Skynet spinner for readability on both HUD palettes.
- Preserve a footer installed after 1337 when toggling the redesign or yielding the editor to another extension.
- Add a segmented status row with palette-colored text and thin chevrons on the terminal background. The `classic` setting keeps the dotted row.
- Add a compact palette-aware startup header and cached read-only Git change counters.
- Add an opt-in approximate long-draft token label using Pi's estimator and expanded pasted text.
- Pin both Pi development packages to 1.7.0.

## [0.5.1] - 2026-11-18

- Publish to npm as `@aeondave/pi-theme-1337`: install with
  `pi install npm:@aeondave/pi-theme-1337`. The Git source keeps working.
- Replace the banner with real Pi sessions in three palettes above a strip of all thirteen, and add
  an animation that shows one session in every palette. The README opens with install and a short
  summary; the full feature list is one click away.
- `npm run test:parity` measures against the installed development `pi-tui` by default instead of
  needing a `../pi` checkout, which failed outright when that checkout had no dependencies.
- Run typecheck, tests, the parity sweep and the dependency audit in CI on Linux, macOS and
  Windows, with Dependabot keeping the two Pi development packages aligned.

## [0.5.0] - 2026-11-17

- Add Cosmos (`1337-cosmos`, alias `cosmos`): starlit mauve text and pastel
  syntax on indigo-black with a star-gold accent and a twinkling-star spinner,
  bringing the collection to thirteen palettes. Its colors come from
  pi-starline's Catppuccin Mocha swatches.
- Name a long-running tool in the status row: once a call has run for half a
  second, `Running npm test…` takes the workspace segment's place (` +2` when
  other calls run beside it) and leaves when the call ends. After three seconds
  it also carries the elapsed time (`Running npm test… 14s`). The right group
  never moves for it, and fast calls never flash.
  `PI_1337_ACTIVITY=off` (config `activity:false`) hides it.
- Fold settled exploration: three or more consecutive `read`/`grep`/`find`/`ls`
  rows become one tally row (`● Read 3 files, searched 2 patterns (ctrl+o to
  expand)`) as soon as the third one settles; the tally stays in place and counts
  up while the run goes on. It counts distinct files and patterns, not calls.
  Click the tally to bring
  that run back, or press the expand key to show every row. Failed calls,
  results with images, `bash`, `edit`, `write` and custom tools always keep
  their own rows, and a thinking row ends a run, so only rows that were truly
  adjacent fold. `PI_1337_GROUPS=off` (config `groups:false`) keeps one row per
  call.
- Quieter tool rows: the title leads while the duration and expand hint recede;
  durations read `4.2s` and are omitted under one second; running output drops
  its `Running:` prefix; short errors lose the lone hint line; write previews
  read `Wrote N lines` with the same number gutter as edits.
- Running and failed commands preview their newest lines instead of their
  first ones, so a long test run visibly progresses and a failure shows the
  error and exit status; earlier output is announced above them. `npm run`
  output no longer spends a preview row on its leading blank line.
- Tool rows cost what Pi's own rows cost: the row shell and its clipped lines
  are reused across frames. A 500-row session rendered a frame in 17 ms with the
  theme on and 89 ms with it toggled off; both are now about 1 ms.
- Keep Pi's theme when it is light: every bundled palette is dark, so the
  package now applies only the framed editor, status row and tool rows there.
  `PI_1337_THEME=<palette>` (or `on`) still forces a palette.
- Replace unpaired UTF-16 surrogates in labels and tool output with `U+FFFD`
  before measuring: they measured zero columns but painted one, so a row could
  run past the terminal edge.
- Qualify development dependencies and test fixtures against Pi 1.5.2, and drop
  the root `undici` override: 1.5.2 already depends on 8.12.3, which the
  override would have downgraded.
- Quiet tool rows say what they found: `· 6 matches`, `· no matches`,
  `· 12 entries`, `· 40 lines`. Read rows show their line range, multi-line
  bash commands show their first line, and a folded run names its files when
  they fit (`Read width.ts, frame.ts · searched 2 patterns`).
- Move the model identity into the top border, top-right: `provider/model ·
  level`, with a reasoning model's thinking level in the palette's thinking
  color, narrowing to `model · level` and then `model`. The bottom border stays
  plain.
- Rebuild the status row as two groups: where you are on the left, the
  session's state on the right (`[▰▱▱▱▱] 136.9k/1M · 13% · ~$48.89 +$1.24 ·
  persona`). Decorations go first (the run's spend, then the window, then the
  gauge, which no longer needs a 90-column row), then path detail, then cost
  and tokens; the
  context percentage stays to the end. It reads the same without pi-persona.
- Show the context window as a denominator (`/200k`, `/1M`) and the current
  run's spend (`+$1.24`), kept after the run settles until the next one.
- Cost fixes: `0.9996` reads `~$1.00`, a tiny positive total reads `~<$0.001`,
  and a background agent's spend that lands while Pi is idle now updates the
  row. The total itself was verified against Pi's own footer sum.
- Remove the agent count from the status row: it counted agents only, also
  queued ones, and repeated pi-persona's own widget.
- Add an end-of-run summary row: duration, files edited with exact +/− lines,
  files written, commands and failures, and the run's estimated cost. Expanded,
  it lists each file. It is stored once as a custom session entry that never
  reaches the model. `PI_1337_SUMMARY=off` (config `summary:false`) turns it off.
- Show what Pi is doing in the terminal title (a named call, working, waiting
  for you, done, failed) and return to Pi's own title at rest, on toggle-off
  and on exit. `PI_1337_TITLE=off` (config `title:false`) leaves it alone.
- Draw other extensions' tool rows in the flat frame: a tool with its own
  `renderCall` and `renderResult` now shows one status dot before its call
  lines and its result under `└`, with no background box. The lines are the
  renderer's own — never rewritten, wrapped or sanitized; one too wide is
  clipped — and its hooks still run once per update with Pi's own row state.
  `/theme-1337` off returns existing rows to Pi's box. Renderers that declare
  `renderShell: "self"` or define only one of the two hooks, results with
  images and image-protocol output stay in Pi's box, and these rows never
  fold. So does a row whose renderer returned a line that is not a string
  (`[undefined, "x"]`): Pi's box paints it as Pi always did.
- Show a running command's timeout as stock Pi does: `● $ npm test (timeout
  30s)` while the command is pending or running, as one dim rung that is the
  first to go on a narrow row and leaves with the final result. Only a
  finite, positive number of seconds Pi's shell would accept is printed.
- An empty third-party row (no line in either slot) takes no line, with the
  redesign on or off. Off, that is one blank row less than stock Pi, which
  prints a separator above its empty box; rows with blank lines or one empty
  slot match Pi exactly.
- Show a run clock in the status row: when no tool is named and the run has
  lasted three seconds, `Working… 45s` takes the workspace segment's place. It
  counts from the run's start across retries and follow-ups, hides during
  prompts and compaction, moves nothing on the right and adds no timer.
  `PI_1337_ACTIVITY=off` hides it with the tool label.
- Say when background work is still running: if pi-persona reports agents,
  monitors, timers or scripts when a run settles, the summary row reads
  `● Turn ended in 9.0s · 7 tool calls · ~$0.08 · waiting on 3 agents, 1
  monitor` with a muted dot instead of `Done`, narrowing to `waiting on 4
  background tasks`, and the terminal title reads `◌ Waiting on 3 agents — …`
  until the work ends, then `✓ Done`. Nothing about it enters the status row.
- Show where a run's time went on the expanded summary row: `model 1m 32s ·
  tools 42s · 48 tok/s`. `tools` is the run's time not spent waiting on the
  model, so it includes retry back-off, compaction and prompts. The line is
  shown whole or not at all: on a row too narrow for `model 1m 32s` it takes
  no line. Summary rows written earlier are unchanged.
- Show thinking time on the same line, as part of the model time: `model 1m
  32s (40s thinking) · tools 42s · 48 tok/s`. It is measured from the stream's
  own thinking events, shown from one second up, and goes after the rate and
  before the tools time when the row narrows.
- Fix the status row clipping the branch to a stub (`…/proj · m…`,
  `/…/src/pi-1337 · fe…`). The left group now gives up whole details: the
  session name, then the branch, then the path down to its last folder. A
  branch is shown whole or not at all; a long session name may shorten, to no
  fewer than nine characters and `…`. The activity label likewise shortens to
  no fewer than seven characters and `…`, and below that the workspace stays.
- Keep context and cost current inside a turn: when a tool call starts, the
  row shows the tokens and spend of the response that launched it instead of
  the figures from before it.
- Follow `!!` in the editor: the prompt marker stays `$` and turns dim, as Pi
  paints a command whose output is kept out of the model's context.
- Share the editor slot with other extensions: `/theme-1337` off restores an
  editor another extension had installed before this one, and leaves in place
  one installed after it. It used to reset the slot to Pi's own editor either
  way. When another extension installs its editor over the frame while the
  redesign is on, Pi's footer and working row come back, so the workspace,
  model, context, cost and spinner stay visible; the frame returns at the next
  `/theme-1337` or session start.
- Show subscription quota in the status row, between the cost and the
  persona: `5h 43% · wk 12%` (percent used of the five-hour and weekly
  windows), `wk 85%` when one window is known, `limit` once the usage limit is
  reached. The percentage warns above 70% and turns to the error color above
  90%; above 70% it stays while the row narrows, and a calm one is a
  decoration that goes after the gauge. It is read only from what the
  provider sends with a response — no request is made for it — so it appears
  after the first response and shows nothing for providers that report
  nothing. Seen on live accounts: Anthropic's subscription headers (weekly
  window) and OpenAI's usage-limit error on a ChatGPT login. Implemented from
  the published Codex client format, not yet seen live: the Codex headers and
  stream event, and Anthropic's five-hour window. `PI_1337_QUOTA=off` (config
  `quota:false`) turns it off.
- Fix a crash when expanding a built-in tool row whose arguments cannot be
  serialized (a BigInt or a circular value): the row now shows `[unavailable
  arguments]`.
- A summary row's failure count names what failed once the total is dropped
  (`1 command failed`, `2 calls failed`); a row with no commands reads
  `wrote 2 files · 1 call failed`.
- Add `PI_1337_MAX_WIDTH` (config `maxWidth`): the framed box's width cap,
  default 100, `0` or `full` for none.
- Fix workspace labels directly under home (`~/src/project`, not
  `~/…/src/project`) and reword the toggle notice to `pi-theme-1337 on/off`.
- Ship `CHANGELOG.md` in the package so Pi can show update notes.
- Add `npm run preview`, which renders a sample session and the framed editor in
  any bundled palette without launching Pi.

## [0.4.2] - 2026-11-12

- Rename the package to `pi-theme-1337` and the command to `/theme-1337`;
  remove the old `/pi-1337` command.

## [0.4.1] - 2026-11-12

- Qualify development dependencies and test fixtures against Pi 1.5.1.
- Describe the full variety of palettes in the README.
- Emphasize separate changed spans in recorded edit diffs while preserving common
  text between edits, Unicode graphemes, semantic colors and narrow-width layout.
- Pair replacements within contiguous change groups after line-number shifts;
  keep uneven, clipped or over-budget groups as full-line colored previews.

## [0.4.0] - 2026-10-25

### Themes

- Add Cyberpunk 2077: dominant neon yellow on black with azure accents.
- Add Cyberpunk 2077 Edgerunner: burgundy-black surfaces, reddish text,
  yellow titles, and cyan accents.
- Add Magma and Skynet Dark, bringing the collection to twelve palettes.
- Rename Split to Poison. Update an explicit `split` / `1337-split` setting to
  `poison` / `1337-poison`.
- Refine the default palette toward 1985 green phosphor with amber accents;
  distinguish Poison's emerald and orchid, and strengthen Cyber and Neon.
- Rework Skynet around Terminator 2's warm-white diagnostic HUD and crimson
  accents; Skynet Dark keeps the red-on-near-black direction.

### Fixes

- Preserve a bundled palette chosen through `/settings` across `/reload`, even
  when `config.json` contains an older startup theme. An explicit
  `PI_1337_THEME` palette still takes precedence.

### Documentation

- Refresh the README with a palette banner, faster setup, and a concise theme
  catalog; move configuration and architecture details into dedicated docs.
- Document palette references, contrast measurements, and motion profiles.

### Development

- Override Pi 1.4.0's Undici dependency to patched 8.12.2 in the repository's
  development install. Pi package pins stay matched at 1.4.0; this does not
  update the user's installed Pi host.

## [0.3.0] - 2026-10-23

- Target Pi 1.4.0 with compact tool views, expandable output, and theme-aware
  diff previews that preserve execution and custom renderers.
- Add distinct status-row color roles, a space-aware context gauge, and
  API-equivalent cost estimates.
- Refresh eight palettes and add validated per-theme text spinner profiles,
  including Skynet's two-row crimson pyramid.
- Remove bundled PNG avatars while retaining optional user-configured avatars.
- Improve renderer caching, toggle restoration, and HTML-export state handling.

## [0.2.0] - 2026-10-20

- Update to Pi 1.3 and improve narrow status rows, activity settlement,
  compaction recovery, usage accounting, and mouse-cache behavior.
- Correct avatar fallback geometry and raise unchanged diff-text contrast.
- Keep RPC, JSON, and print modes free of presentation side effects.

## [0.1.2] - 2026-10-02

- Update to Pi 1.0, correct autocomplete and mouse positioning, and improve
  Kitty avatar centering.
- Move theme options into `.pi1337` sidecars and add optional config-file
  settings with environment overrides.

## [0.1.1] - 2026-09-16

### Performance

- Cache unchanged editor layout during spinner-only redraws while preserving
  invalidation for input, text, padding, resize, autocomplete, and mouse input.
- Coalesce out-of-band stderr repair redraws into a bounded 16 ms frame window,
  including asynchronous write bursts.

### Documentation and tests

- Document the editor cache and redraw guard behavior.
- Add regression coverage for editor layout reuse, coordinate translation, and
  asynchronous redraw coalescing.
