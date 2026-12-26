# Theme-driven text motion

Bundled themes use text spinners, not PNG mascots. Glyphs and timing come from
the adjacent `.pi1337` sidecar; color defaults to the active palette's `accent`
token, with an optional validated RGB override. There is only one animation
timer.

| Theme | Motion | Interval | Reserved cells |
|---|---|---:|---:|
| `1337` | Braille rotation | 90 ms | 1 |
| `1337-amber` | ASCII baton | 120 ms | 1 |
| `1337-ice` | Quarter circles: `◴ ◷ ◶ ◵` | 150 ms | 1 |
| `1337-cyber` | Pulse: `· • ● •` | 140 ms | 1 |
| `1337-cyberpunk-2077` | Electric ladder bars: `▁▃▅` → `▃▅▇` → `▅▇▁` → `▇▁▃` → `▅▂▆` → `▃▅▇` | 140 ms | 3 |
| `1337-cyberpunk-2077-edgerunner` | Electric ladder bars: `▁▃▅` → `▃▅▇` → `▅▇▁` → `▇▁▃` → `▅▂▆` → `▃▅▇` | 140 ms | 3 |
| `1337-neon` | Diamonds: `◇ ◈ ◆ ◈` | 160 ms | 1 |
| `1337-cosmos` | Twinkling star: `⋆ ✧ ✦ ✧` | 180 ms | 1 |
| `1337-cosmic-dark` | Gold star pulse `· ⋆ ✧ ✦ ✧ ⋆` | 160 ms | 1 |
| `1337-poison` | Half circles: `◐ ◓ ◑ ◒` | 140 ms | 1 |
| `1337-magma` | Heat bars: `▁▃▆` | 120 ms | 3 |
| `1337-doom` | Furnace pulse: `▁ ▃ ▅ ▇ ▆ ▄ ▂` | 100 ms | 1 |
| `1337-fallout` | Pixel rotation: `▖ ▘ ▝ ▗` | 150 ms | 1 |
| `1337-skynet` | Pyramid: one triangle above two | 180 ms | 3 |
| `1337-skynet-dark` | Pyramid: one triangle above two | 180 ms | 3 |

Both Skynet profiles activate one triangle at a time:

```text
 ▲       △       △
△ △     ▲ △     △ ▲
```

Both Skynet profiles use the crimson `#ff5f6b` pyramid. All other profiles
use their palette's semantic accent. Cyberpunk 2077 uses a cyan-blue accent
(`#52c9ff`), and Edgerunner uses a cyan accent (`#00e6e6`). The explicit color
override belongs only to the Skynet sidecars, not either theme palette.

## Dynamic effects

All 15 bundled palettes can show a strip directly above the prompt while a
reasoning model works. Todo lists, subagents and other above-editor widgets
stay above the strip, even if they appear mid-run. In fullscreen, the strip
shrinks or disappears before it would crowd out the editor, status or
autocomplete. It returns when space opens up during the run.
Use `/theme-1337 settings` → **Off** to hide all strips without changing
the spinner. The [saved preference](configuration.md#dynamic-effects) also
accepts `"dynamicEffects": false` or `PI_1337_DYNAMIC_EFFECTS=off`.

| Palette | Signal | More background work |
| --- | --- | --- |
| `1337` | Phosphor rain: falling green streaks. | Faster motion |
| `1337-amber` | Amber pulse: travelling oscilloscope pulse. | Faster motion |
| `1337-ice` | Aurora: turquoise blue light curtains. | Faster motion |
| `1337-cyber` | Data stream: opposing blue/cyan packets. | Faster motion |
| `1337-neon` | Synthwave: crossing pink/cyan waves. | Faster motion |
| `1337-cosmos` | Meteor shower: gold/lilac shooting stars. | Faster motion |
| `1337-cosmic-dark` | Starfield: twinkling stars. | Faster motion |
| `1337-poison` | Toxic mist: green with orchid pockets. | Faster motion |
| `1337-magma` | Lava flow: glowing molten orange pools. | Faster motion |
| `1337-skynet` | Red scanner: one red sweep with bright core and trail. | Faster motion |
| `1337-skynet-dark` | Diagnostic HUD: downward-scrolling red readouts, a pixel legend and live plots. | Faster motion |
| `1337-doom` | [Doom fire](#doom-fire) | Faster wind ripples |
| `1337-fallout` | Geiger glow: lime strikes linger like phosphor. Brighter hits send out rings. | More frequent strikes |
| `1337-cyberpunk-2077` | Chroma tear: bursts split a moving yellow trace into cyan and magenta bands. | More frequent bursts |
| `1337-cyberpunk-2077-edgerunner` | Neural overload: a red trace splits into cyan and yellow bands. | More frequent bursts |

Skynet Dark generates fictional diagnostic lines, not session or system data.
New lines enter at the top and dim as they move down. The waveform keeps moving
between lines. With enough room, a five-pixel-tall legend cycles through
`SCAN`, `SYNC`, `ECHO` and `DATA`, and the side panel alternates between a
spectrum and a branching circuit. Narrow layouts keep a short readout and wave.
The regular Skynet palette keeps its single red scanner.

Each strip uses its spinner's clock and the same effort and size limits as
Doom below. Background counts come from pi-persona if present; they never start
a strip or add rows on their own. At settlement the strips fade; the Cyberpunk
bands also realign and dim. Aborting, opening a blocking prompt, compacting or switching away clears
the effect immediately. The text, cursor and editor borders never glitch.

Try `npm run preview -- 1337-fallout 1337-cyberpunk-2077 1337-cyberpunk-2077-edgerunner`
to see snapshots at all five heights.

## Doom fire

On `1337-doom`, the editor is clear at rest. When a run starts, a strip of
embers appears above it. The flames grow or shrink by half a cell every 100 ms
toward the **selected thinking level**. Try `/thinking high`, submit a prompt,
then switch to `/thinking low` during the run. Pi only offers levels the model
supports.

| Level | low | medium | high | xhigh | max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rows | 1 | 2 | 3 | 4 | 5 |

At `off`, `minimal`, or without a reasoning model, the target is zero. Short
terminals cap the height; fewer than 12 terminal rows or 24 box columns hide it.
At 24 terminal rows all five levels fit. The strip follows the centered editor
up to 240 columns. To hide it, set `"doomFire": false` in the extension config
and run `/reload`, or start Pi with `PI_1337_DOOM_FIRE=off`.

The flames start upright. When pi-persona first reports background work, the
wind picks left or right at random. It holds that side without pauses for as
long as at least one agent, monitor, timer or script remains. Adding or removing
tasks changes the ripple speed, not the direction or effort: one task gives
0.75 cycles per second, six give 2, and larger counts approach 2.5.

Only a return to zero lets the flames straighten, over at most 400 ms. They
keep their natural flicker while Pi works. The next batch picks a fresh side,
even if it starts before the flames have fully straightened. The new choice
can be the same as the previous one.

The [Doom Fire Algorithm Playground](https://github.com/filipedeschamps/doom-fire-algorithm)
by Filipe Deschamps inspired the effect. This implementation propagates heat
upwards with wind and cooling, packing two pixels into each terminal cell with
Unicode blocks. Pi maps the colors to truecolor or 256 colors. No image
protocol, network connection or extra timer is needed. The spinner advances
the flames while Pi works. When the run settles, the spinner stops immediately.
Over the next 480 ms the tips recede, then the last coals fade into the
background. This uses Pi's own redraws and never delays typing or a new run.
Interrupting, opening a blocking prompt, compacting or switching away from
Doom clears the fire immediately.
Run `npm run preview -- 1337-doom --width 100` to compare all five heights.

## Configure a profile

For `my-theme.json`, put the profile in `my-theme.pi1337`:

```json
{
  "spinner": {
    "frames": [[" ▲ ", "△ △"], [" △ ", "▲ △"], [" △ ", "△ ▲"]],
    "intervalMs": 180,
    "color": "#ff5f6b"
  }
}
```

Frames may be legacy single-row strings or explicit arrays of one or two row
strings, for example `[" ▲ ", "△ △"]`. Every frame must have the same height;
each row must have the same host-measured width of 1–3 columns. Controls, bidi
characters, tabs, blank rows/frames, and unequal geometry are rejected. Raw
newlines are never accepted. Each row is limited to 256 UTF-16 code units, with
1–32 frames total. `color`, when present, must be exactly `#RRGGBB`; invalid
profiles fall back to the standard braille spinner. The interval defaults to
90 ms and must be between 60 and 500 ms.

A two-row animation reserves its indicator width plus one cell on the status
row (four cells for both Skynet profiles), even when idle or waiting. This reduces the status
layout budget without changing the input
viewport. When there is one input row and no menu, the lower art occupies the
right side of the existing status row. With at least two content rows, it uses
the second content row. Autocomplete never gains a row or changes suggestion
indices: if only one content row is available while a menu is open, the compact
fallback displays only the top triangle. Waiting displays `?` on top and clears
the bottom row. The extra reserved gutter cell can carry a down-scroll marker
beside the lower triangle.

## Layout and lifecycle

The editor reserves the profile's indicator width even while idle or waiting.
Starting or stopping motion therefore does not shift the cursor, rewrap input,
or change the mouse viewport. At extremely narrow widths, the normal bare-editor
fallback remains available.

A blocking prompt pauses motion and shows a static `?`. Manual compaction uses
the same timer. The timer stops on settlement, disable and shutdown—not merely
on `agent_end`, because retries and queued work may follow. A live theme change
resets the frame and resumes only if work is active and no prompt is blocking.

Selecting another theme through `/settings` loads its profile. After editing a
sidecar in place, use `/reload`. RPC, JSON and print modes do not start the timer.

The visual references were [Skynet Hunter](https://github.com/paullaudeman/skynet-hunter)
and the [CLI/ASCII spinner collection](https://codepen.io/moritzjacobs/pen/WXBPxO).
These profiles are an original text implementation; no upstream renderer code,
CSS animation or image assets are bundled.
