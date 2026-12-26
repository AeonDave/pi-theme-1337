# Configuration

pi-1337 reads extension settings from environment variables and an optional JSON file. A per-theme `.pi1337` sidecar holds spinner, background, and avatar settings that do not belong in Pi's theme schema.

## Extension settings

The default file is `~/.pi/agent/1337-theme/config.json`. Pi's `PI_CODING_AGENT_DIR` changes the base directory; `PI_1337_STATE_DIR` can set the config directory directly.

```json
{
  "theme": "cyber",
  "copyKey": "alt+c",
  "polish": true,
  "background": "off"
}
```

Missing or invalid files fall back to defaults. Unknown keys and values with the wrong type are ignored. Environment values take precedence over their matching file settings. A misspelled `on`/`off` value, width or status style falls back to the file. `PI_1337_THEME`, `PI_1337_BG`, `PI_1337_COPY_KEY` and `PI_1337_THINKING_LABEL` replace the file value whenever they are set, even when empty or misspelled.

After editing `config.json`, run `/reload`. A running Pi keeps the environment it started with, so restart it after changing a variable.

| Environment variable | File key | Default | Behavior |
| --- | --- | --- | --- |
| `PI_1337_DISABLE` | `disable` | off | Any non-empty value disables the extension, including `/theme-1337` and the copy key. `off` enables it even with `"disable": true` in the file. |
| `PI_1337_POLISH` | `polish` | on | Set `off` to keep Pi's standard tool renderers; `on` enables compact tool rows and previews. |
| `PI_1337_ACTIVITY` | `activity` | on | Set `off` to stop naming long-running tools in the status row and to hide the run clock (`Working… 45s`). Read when the extension loads. |
| `PI_1337_GROUPS` | `groups` | on | Set `off` to keep one transcript row per tool call; `on` folds runs of three or more settled read/search/list rows into one tally row. Needs `PI_1337_POLISH`; read when the extension loads. |
| `PI_1337_THEME` | `theme` | on | Select a palette, use `off` to keep the current Pi theme, or leave unset to respect Pi's bundled `/settings` choice. All bundled palettes are dark: on a light Pi theme the package keeps that theme unless a palette is set here or `PI_1337_THEME` is `on`. The same holds for a `light/dark` pair in Pi's settings. |
| `PI_1337_COPY_KEY` | `copyKey` | `alt+c` | Set the key chord used to copy the editor's logical buffer. An empty value disables it. |
| `PI_1337_MAX_WIDTH` | `maxWidth` | 100 | Widest framed editor box in columns; `0` or `full` removes the cap. Values below 40 are raised to 40 and invalid values are ignored. Read when the extension loads. |
| `PI_1337_SUMMARY` | `summary` | on | Appends one summary row when a run that used tools, was interrupted or failed settles; `off` writes none and hides existing ones. The row is a custom session entry: it never reaches the model and stays in the session file. Read when the extension loads. |
| `PI_1337_TITLE` | `title` | on | Shows the run state in the terminal title (`● Running npm test… — repo`) and restores Pi's own title at rest; `off` never touches the title. Read when the extension loads. |
| `PI_1337_QUOTA` | `quota` | on | Shows the subscription quota the current provider reports in the status row: `5h 43% · wk 12%`, `wk 85%`, or `limit`. `off` registers no response or stream handler and leaves the row as it is. Read when the extension loads. |
| `PI_1337_STATUS_STYLE` | `statusStyle` | segmented | Palette-colored text and thin chevrons. Choose `classic` for the dotted row. |
| `PI_1337_HEADER` | `header` | on | Compact startup header with palette, workspace and command hints. `off` leaves the header alone. |
| `PI_1337_GIT_STATUS` | `gitStatus` | on | Cached Git change counters beside the branch. `off` starts no Git process. |
| `PI_1337_DYNAMIC_EFFECTS` | `dynamicEffects` | on | Show [dynamic effects](theme-motion.md#dynamic-effects) above the editor in all 15 bundled palettes. `off` hides them all, even with `doomFire` on. |
| `PI_1337_DOOM_FIRE` | `doomFire` | on | Show [effort-scaled fire](theme-motion.md#doom-fire) above the editor during runs in `1337-doom` only. Wind follows optional pi-persona background counts. `off` hides the fire without changing the spinner or palette. Read at load. |
| `PI_1337_DRAFT_TOKENS` | `draftTokens` | off | Approximate size of long text drafts, using Pi's estimator and expanded pasted text; shown only when idle. |
| `PI_1337_THINKING_LABEL` | `thinkingLabel` | `∴ thinking` | Set the collapsed thinking label. |
| `PI_1337_BG` | `background` | theme | Set `on`/`auto` to use the palette background, `off` to leave the terminal unchanged, or a hex color such as `#101820`. Any other value leaves the terminal unchanged. |
| `PI_1337_STATE_DIR` | — | `<agent-dir>/1337-theme` | Set the directory containing `config.json`. |

### Dynamic effects

Run `/theme-1337 settings` and choose **On** or **Off**. The first option is the
current setting. Enter confirms, Escape cancels. A change takes effect immediately
and saves `dynamicEffects` in the extension's `config.json`, not Pi's settings file.
It leaves the spinner, editor and terminal tint alone. Pi's built-in `/settings`
is where you choose the palette.

Setting `PI_1337_DYNAMIC_EFFECTS` to `on` or `off` locks the choice; the command
reports the override instead of changing the file. The separate `doomFire`
opt-out still applies when effects are on. For manual edits or a symlinked
config, edit the file directly and run `/reload`. The menu will not replace
a symlink or malformed JSON.

### Theme selection

Choose any bundled palette in `/settings`. Pi remembers your choice. With `PI_1337_THEME` unset, the `theme` value in `config.json` seeds startup only when no bundled palette is already selected. An explicit `PI_1337_THEME` palette alias or full name pins that palette. `on` uses the current bundled choice or the default green palette. `off` leaves the current Pi theme in place while the editor redesign remains active.

If Pi's `theme` setting is a pair such as `light/dark`, Pi follows the terminal's appearance and the package leaves the pair alone. Name a palette inside the pair to use it for one half: `light/1337-ice`. Selecting a palette here or with `PI_1337_THEME` replaces the pair in Pi's settings.

Use any [bundled name](../README.md#palettes) with or without the `1337-` prefix. For instance, `cosmic-dark` and `1337-cosmic-dark` select the same palette. The aliases `green` and `blue` select `1337` and `1337-cyber` respectively.

## Status presentation

The segmented style draws the path in the palette's accent color and the branch in its success color. Thin Unicode chevrons separate the labels on the terminal background. Both styles retain the same two groups and width priorities. The model stays in the top border, and the context percentage remains the last session metric to yield.

Git badges count staged (`+2`), modified (`~1`), untracked (`?1`) and conflicted (`!1`) entries. Clean repositories show no badge; unavailable, failed or incomplete probes show no claim about cleanliness. Untracked directories count as one entry, as in `git status --untracked-files=normal`. The read-only probe runs through Pi's public executor with optional Git locks disabled, a 1.5-second timeout and a 1 MiB output cap. Results are cached for one second during tool activity; activation, branch changes and run settlement force refreshes. Edits made externally while Pi is idle appear at the next such event; there is no polling timer. Counters yield before branch and session details on narrow screens.

With `draftTokens: true`, a draft of at least 256 estimated tokens shows a whole approximate label such as `~1.2k tok` in the idle left slot when it fits. This is Pi's conservative character-based estimate, not the model's tokenizer. Paste placeholders are expanded before estimating. It never changes the session context figure and disappears while Pi is working or waiting for a prompt response.

The header follows live palette changes and uses the editor's width cap and margins. Toggling the redesign off restores Pi's header if ours still owns the slot; a header installed later by another extension is left alone. Pi exposes no getter for a previously installed custom header, so an earlier extension's header cannot be restored automatically. Disable our header when another extension should own it.

These settings are read when the extension loads.

## Activity label and tool grouping

While Pi works, a tool call that has been running for half a second is named in the status row, in the workspace segment's place: `Running npm test…`, `Reading stats.py…`, after three seconds with the elapsed time (`Running npm test… 14s`), and with ` +2` when other calls run beside it. The right group (usage, cost, persona) never moves for it, fast calls never flash, and the workspace returns when the call ends. The label comes only from Pi's tool events and adds no timer. When no tool is named and the run has lasted three seconds, the same place shows the run clock, `Working… 45s`; it counts from the run's start, and is hidden during prompts and compaction and for a run that began while the redesign was toggled off. `PI_1337_ACTIVITY=off` (config `activity: false`) hides both.

Three or more consecutive `read`, `grep`, `find`, or `ls` rows fold into one tally row — `● Read 3 files, searched 2 patterns (ctrl+o to expand)` — as soon as the third one settles. The tally stays in place and counts up while the run goes on; a call still running keeps its own row. Anything that paints a row ends a run: `bash`, `edit`, `write`, custom tools (their rows never fold, including those drawn in the flat frame), a message, or a thinking row. Failed calls and results with image attachments always keep their own rows. The tally names its files when the whole row fits (`Read width.ts, frame.ts · searched 2 patterns`) and counts them otherwise; it counts distinct files and patterns, so paging one file three times reads `Read 1 file`. Left-clicking the tally brings that run back; the host's expand key (Ctrl+O) shows every row; history rebuilt on resume, tree navigation, or compaction stays unfolded. `PI_1337_GROUPS=off` (config `groups: false`) disables folding; it also needs `PI_1337_POLISH`, which owns the tool rows.

## Subscription quota

When the current provider reports subscription usage, the status row shows it between the cost and the persona as percent used: `5h 43% · wk 12%` (five-hour and weekly windows), `wk 85%` when only one window is known, or `limit` once the provider says the usage limit is reached. Above 70% the percentage takes the warning color and above 90% the error color; a figure not confirmed for thirty minutes turns dim while it is calm.

Use `/theme-1337 quota` to see all reported windows without toggling the redesign. For example, `wk 81%` in the frame means **81% used**, or about 19% remaining. The command checks expiry even when the row is too narrow and flags older readings as stale. It makes no network requests.

**OpenAI sign-in matters.** Pi's `openai` provider with direct ChatGPT sign-in is different from `openai-codex`. In a successful direct response we observed neither quota headers nor a rate-window event. OpenAI [does not currently support a remaining-quota query for that login](https://github.com/openai/sign-in-with-chatgpt-devkit/issues/3#issuecomment-5936080960). The command points to [ChatGPT Settings → Usage](https://chatgpt.com/settings/usage) when no percentages are available or a limit is reached. A limit can apply to the app rather than the whole plan. Session tokens, context percentages and API throughput limits do not measure weekly allowance.

With Radius, the same place names the credits that paid for the model's last answer, as Pi's own footer does: `sub` for membership credits, `payg` for pay-as-you-go.

Anthropic can report the weekly window in its response headers. Codex can report durations and percentages via `x-codex-*` headers or a `codex.rate_limits` event. Providers that report nothing leave the row unchanged. A generic rate-limit error is not treated as a subscription limit. The plan, the absolute limit and when a `limit` lifts are not known.

Set `PI_1337_QUOTA=off` (or `"quota": false`) to turn it off; the row is then exactly as it is without the feature.

## Theme sidecars

For a theme file named `my-theme.json`, place optional extension settings in `my-theme.pi1337` beside it. The sidecar is JSON but uses a non-`.json` extension so Pi does not load it as another palette.

```json
{
  "spinner": {
    "frames": ["·", "•", "●", "•"],
    "intervalMs": 120
  },
  "background": "on",
  "avatar": {
    "working": ["[ thinking ]"]
  }
}
```

Every bundled palette has a spinner profile. Cosmic Dark, Cyberpunk 2077, Doom, Edgerunner, Fallout, Skynet, and Skynet Dark also opt into tinting the terminal background. The terminal controls opacity and blur. Bundled palettes do not configure avatars.

Selecting a different palette in `/settings` loads its sidecar. After editing a sidecar in place, use `/reload`.

### Background tint

Tint is off unless enabled by a config value or the active theme sidecar. `PI_1337_BG` or the `background` setting overrides the sidecar: `on`/`auto` uses the palette's `void` color, a valid `#rgb` or `#rrggbb` sets an explicit tint, and `off` or anything else disables tinting. The extension resets the tint when its redesign is turned off or Pi shuts down.

### Optional avatar

Avatars are user-configured widgets; none are included in the bundled palettes. Use ASCII lines or an image path in `avatar` frames. For example, the `working` frame above appears while the model is working and falls back to `idle` if configured. Paths are resolved relative to the theme file.

Avatar objects accept optional `align` (`left` or `center`) and `placement` (`belowEditor` or `aboveEditor`) settings. The default placement is below the editor. Image display depends on terminal image support; configure ASCII lines as a fallback when needed.

See [theme motion profiles](theme-motion.md) for accepted spinner frame shapes, geometry limits, and timing.
