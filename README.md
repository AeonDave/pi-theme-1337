# pi-theme-1337

Fifteen dark palettes for [Pi](https://pi.dev), from phosphor green to Doom’s olive steel and orange fire. Use the colors alone or keep the bundled extension for a framed prompt, compact tool output and live session stats.

![Pi running the same session in the phosphor, neon and Cyberpunk 2077 palettes, with color swatches below.](assets/banner.png)

[Install](#install) · [Doom fire](#doom-fire) · [What it adds](#what-it-adds) · [Palettes](#palettes) · [Use](#use) · [Settings](#essential-settings)

## Install

Tested with Pi 1.12.0. The package requires Node.js 22.19 or later.

```sh
pi install npm:@aeondave/pi-theme-1337
```

Open Pi or enter `/reload`, then choose **Theme** in `/settings`. Pi remembers your choice. To try Doom for one launch without changing your saved palette, run `pi --use-theme 1337-doom`.

To update an existing npm install, run this in your terminal, then enter `/reload` in Pi.

```sh
pi update --extension npm:@aeondave/pi-theme-1337
```

You can also install from Git with `pi install git:github.com/AeonDave/pi-theme-1337`. For a local checkout, run `pi install .` in the repository. After pulling changes into that checkout, `/reload` picks them up.

## Doom fire

Choose **`1337-doom`** in `/settings` and send a prompt with a reasoning model. The fire starts at the prompt, rises from one row at `low` to five at `max`, then fades to embers when the run ends. At rest, the space returns to the chat.

[![Doom at max effort: orange pixel flames above the framed Pi prompt, with a sample background task count in green.](docs/doom.png)](docs/doom-fire.gif)

With `pi-persona`, the first background task picks a wind direction. More tasks make the flames ripple faster. They lean the same way until the last task finishes. The green count in the preview is a demo caption.

[Watch the animation](docs/doom-fire.gif) · [Effort levels and motion settings](docs/theme-motion.md#doom-fire)

## What it adds

- **Optional Flow shortcut.** With a compatible [pi-persona-flow](https://github.com/AeonDave/pi-persona-flow) attached, left-click **● Flow ↗** on the bottom-right border to open the shared dashboard in the current workspace. The optional **⚠ N** counts active signals across all workspaces, including ones acknowledged locally in a browser. **◌ Flow** means reconnecting; **! Flow** means unavailable. Without Flow, the border stays plain. If mouse input is unavailable or the frame is too narrow, use `/dashboard`. The theme never receives the dashboard URL or token.
- **A framed prompt.** The startup header shows the active palette and workspace. The top edge of the editor shows the model and its active thinking level. Each palette has its own spinner.
- **Fullscreen navigation.** Matches use the palette's accent. Pi inverts the current one so you can follow it as you jump between results. A bright scrollbar thumb marks your position in the chat.
- **A slim status row.** Colored text and thin chevrons sit directly on the terminal background. For example, `main › +1 › ~2 › ?1` means one staged entry, two modified entries and one untracked entry on `main`. Conflicts use `!`. A clean branch shows just its name.
- **Session information at a glance.** The right side shows context usage, estimated cost and subscription quota when the provider reports it. While a tool runs, its name and elapsed time appear on the left (for example, `Running npm test… 14s`). As the terminal narrows, the row keeps the context percentage visible longest. The frame replaces Pi's footer, so status text from other extensions does not appear there.
- **A compact transcript.** Long paths shorten to keep the filename and read range visible. In terminals that support links, click a path to open the file. Three or more consecutive reads, searches or directory listings can fold into a single row. Click the tally to expand that group, or press `Ctrl+O` to expand all tools. Edit previews highlight changed spans, and failed calls stay visible. `cd web && npm test` reads `npm test · in web`, and an `rg` or `grep` command that finds nothing says `no matches` instead of failing.
- **An end-of-run summary.** After a run that used tools, the transcript can show `● Done in 2m 14s · edited 3 files +42 −7 · wrote 1 file · 1 command failed`. Expand it with `Ctrl+O` for per-file detail and timing. The terminal title shows when Pi is working or waiting for you.

With `pi-persona`, the status row shows your active persona and the summary reports background work. Image reads keep Persona's inline preview. When graphics are unavailable, the row can suggest `show_image` if that tool is active.

### Code cards and mouse copy

Sent prompts have a rounded accent border marked with just `>`. Drag across
a prompt in fullscreen to copy its text without the border or marker.

Once a reply finishes, fenced code gets a rounded frame with the language in
the top edge (`bash`, `python`, `typescript`, …) and Pi's syntax colors.
In **Pi fullscreen**, drag across the code, even from border to border. The
copy leaves out the frame, label, common indentation and display wraps.
Relative indentation, tabs, blank lines and literal `│` characters stay intact.

You can also drag across an **unsent prompt** in fullscreen. The copy keeps
your indentation and line breaks, not the rails, centering spaces or status row.
Use `Alt+C` for the whole draft, including offscreen text and expanded pastes.

Pi controls copy-on-select. Terminal selection such as Shift-drag bypasses the
extension. If the installed Pi fails the compatibility checks, both rendering
and copying stay native. See [language detection, supported selections and limits](docs/code-cards.md).

## Palettes

![The same tool calls, code diff and editor rendered in all 15 palettes, including Cosmic Dark and Doom.](assets/palettes.gif)

| Theme in `/settings` | Character |
| --- | --- |
| `1337` | Yellow-green phosphor with amber UI accents, inspired by a 1985 PC. |
| `1337-amber` | Bright amber CRT with cream-gold accents. |
| `1337-ice` | Cool cyan-blue phosphor. |
| `1337-cyber` | Indigo surfaces, periwinkle text and electric cyan. |
| `1337-cyberpunk-2077` | Neon yellow on black. A yellow signal splits into cyan and magenta bands. |
| `1337-cyberpunk-2077-edgerunner` | Muted red on burgundy-black. A red signal breaks into cyan and yellow bands. |
| `1337-neon` | Synthwave violet, hot pink and cyan. |
| `1337-cosmos` | Starlit mauve and pastel syntax on indigo-black, with a star-gold accent. |
| `1337-cosmic-dark` | Lilac text on near-black, rose and cyan syntax, and a pulsing gold star. |
| `1337-poison` | Emerald green with orchid and cyan accents. |
| `1337-magma` | Molten coral-orange with crisp cyan accents. |
| `1337-doom` | Sand on dark olive steel, rust-orange accents, acid green and violet. [Animated fire](#doom-fire) follows thinking effort. |
| `1337-fallout` | Yellow-lime Pip-Boy phosphor with glowing Geiger pulses and fading rings. |
| `1337-skynet` | Warm-white Terminator HUD with red accents on red-tinted black. |
| `1337-skynet-dark` | Deep red lettering on near-black. A scrolling diagnostic HUD pairs synthetic readouts with pixel waveforms and circuit diagrams. |

## Use

- **Turn off the [dynamic effects](docs/theme-motion.md#dynamic-effects)** above the prompt with `/theme-1337 settings` → **Off**. This saves the choice for all 15 bundled palettes without turning off the spinner or changing your colors.
- **Check subscription usage** with `/theme-1337 quota`. In the frame, `wk 81%` means 81% used. The command also shows the 19% remaining, even when the frame is too narrow. If direct ChatGPT sign-in reports no percentage, check [ChatGPT usage](https://chatgpt.com/settings/usage).
- **Toggle the redesign** with `/theme-1337`. To use the palettes with your own editor and footer on every launch, set `"disable": true` in the config file and select a palette in `/settings`. This also removes `/theme-1337` and `Alt+C`.
- **Keep your current Pi theme** with `PI_1337_THEME=off` and use the framed editor. To pin a particular palette across sessions, set the variable to its name, such as `1337-skynet-dark`. Leave the variable unset to choose freely in `/settings`. A light and dark pair chosen there stays as it is; to use a palette with one, name it in the pair, for example `light/1337-ice`.
- **Copy your prompt** with `Alt+C`. The clipboard gets your original line breaks and the full text of folded pastes.

## Essential settings

Edit `~/.pi/agent/1337-theme/config.json`, then enter `/reload`. This example switches to the classic dotted separators and enables Pi’s approximate token count for long drafts, including pasted text.

```json
{
  "statusStyle": "classic",
  "draftTokens": true
}
```

The default style is `segmented`. Set `"dynamicEffects": false` to hide all dynamic effects or `"doomFire": false` to hide only Doom’s flames. To hide the startup header or Git counters, set `header` or `gitStatus` to `false`. Environment variables override their matching file settings. [Full configuration reference](docs/configuration.md)

## Related docs

- [Palette colors and contrast](docs/palette-design.md)
- [Spinner previews and timings](docs/theme-motion.md)
- [Architecture and rendering](docs/architecture.md)
- [Changelog](CHANGELOG.md)

## Development

```sh
npm ci
npm run typecheck
npm test
npm run test:parity
npm run preview -- 1337-doom --width 80
```

The preview uses the package’s renderers. Pass `--all` for every palette or `--plain` for text you can diff. The parity test checks rendered widths against the pinned Pi TUI. Set `PI_TUI` to another installed `pi-tui/dist/index.js` to check that version.
