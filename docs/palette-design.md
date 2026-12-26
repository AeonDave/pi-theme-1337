# Palette design

All fifteen palettes define all 56 color roles in Pi 1.12.0, including the five optional roles. Each pairs vivid text with dark surfaces, except for the Terminator 2 HUD palette, which uses warm-white text on red-tinted black. Tool output remains legible body text, semantic status roles stay distinct, and no palette ships images.

## Palette anchors

| Theme | Void / panel / selection | Body / accent | Success / error / warning / highlight |
|---|---|---|---|
| `1337` | `#04140b` / `#0b2614` / `#2d3630` | `#78ef74` / `#ffc35c` | `#30d672` / `#ff9c78` / `#ffe55c` / `#c6ffd5` |
| `1337-amber` | `#171009` / `#281d11` / `#3b2d19` | `#ffbd68` / `#ffdda0` | `#a6df62` / `#ff765e` / `#ffeb3b` / `#fff0c5` |
| `1337-ice` | `#0b151d` / `#142630` / `#323a3b` | `#9de4ff` / `#aff5ff` | `#71e8c0` / `#ff8c9c` / `#ffe36d` / `#d8f8ff` |
| `1337-cyber` | `#0b1022` / `#151c34` / `#202b43` | `#8baeff` / `#42e8ff` | `#75e6b6` / `#ff718f` / `#ffe36d` / `#dce4ff` |
| `1337-cyberpunk-2077` | `#000000` / `#111000` / `#211c00` | `#fcee0a` / `#52c9ff` | `#b5e8ff` / `#ff5364` / `#ff8a00` / `#fff09a` |
| `1337-cyberpunk-2077-edgerunner` | `#100307` / `#1d0710` / `#2f1720` | `#ff8995` / `#00e6e6` | `#ffd43b` / `#ff5368` / `#ff8c00` / `#ffe65a` |
| `1337-neon` | `#170f21` / `#291b39` / `#3d2c50` | `#e589ff` / `#ff62da` | `#6bdf9a` / `#ff759b` / `#ffe36d` / `#ffe0ff` |
| `1337-cosmos` | `#11111b` / `#1a1a30` / `#292a3e` | `#ccaaff` / `#f9e2af` | `#a6e3a1` / `#f38ba8` / `#fab387` / `#e4e9fc` |
| `1337-cosmic-dark` | `#02030a` / `#090d20` / `#262044` | `#b7aaff` / `#ffda80` | `#55edc4` / `#ff7098` / `#ff995e` / `#e6f2ff` |
| `1337-poison` | `#091610` / `#14271d` / `#302439` | `#69f29a` / `#e17bff` | `#54d384` / `#ff748f` / `#ffe36d` / `#d5ffe2` |
| `1337-magma` | `#160d0b` / `#271711` / `#3a2319` | `#ff9876` / `#46e5df` | `#69df97` / `#ff677e` / `#ffd166` / `#ffe0c9` |
| `1337-doom` | `#11130f` / `#20241b` / `#252a20` | `#ffdb78` / `#ff8b2e` | `#b8f13f` / `#ff5967` / `#ffd05a` / `#fff0bd` |
| `1337-fallout` | `#111608` / `#202a12` / `#30372e` | `#c8f96c` / `#e7ff72` | `#90d83e` / `#ff9a4d` / `#ffdc35` / `#f2ffd0` |
| `1337-skynet` | `#0c0304` / `#25070a` / `#451016` | `#fff1ed` / `#ff5f6b` | `#ffb8b3` / `#ff8a9d` / `#ffe5df` / `#ffd3cf` |
| `1337-skynet-dark` | `#090103` / `#160406` / `#2f151a` | `#ff817d` / `#ff5964` | `#ff9f45` / `#ff69a4` / `#ffb5ad` / `#ffaba5` |

The default `1337` palette takes its visual direction from the green P39 phosphor and long-persistence monochrome displays of early IBM PCs. Its yellow-green body and deep green surfaces keep that CRT character; amber/gold UI accents are a deliberate design adaptation, not a claim that the original monochrome hardware displayed multiple colors. Poison remains more emerald, with orchid and cyan syntax; the identity test keeps their body and accent hues in separate families.

Cyber uses periwinkle text, electric-cyan accents, lavender keywords, and blue-indigo surfaces. The screenshots in the [Cyberpunk 2077 inspired theme post on r/S24Ultra](https://www.reddit.com/r/S24Ultra/comments/1g2krv1/cyberpunk_2077_inspired_theme/) use black fields, dominant bright yellow, and cyan-blue accents. This palette adapts that visual hierarchy with a neon-yellow body, a cyan-blue accent, pale cyan for success and strings, and contrast-adjusted semantic roles; it is a terminal interpretation, not an exact game or phone theme reproduction.

The Edgerunner variant takes visual direction from the Blender theme [Cyberpunk2077 by mamane-kabirou](https://extensions.blender.org/themes/cyberpunk2077/). The reference screenshots combine dark burgundy-red surfaces and muted red interface text with yellow labels and cyan highlights. The terminal palette interprets those color relationships with a muted red body (`#ff8995`), yellow titles (`#ffe65a`), cyan accent (`#00e6e6`), and burgundy-black surfaces; it does not reuse the Blender theme's XML.

Doom pairs warm sand with cool olive steel. Unlike Magma's coral and cyan or Skynet's red HUD, it uses rust-orange for the interface, acid green for success, and violet and steel blue for functions and types. Its [fire](theme-motion.md#doom-fire) is drawn from text and block glyphs in the editor's own block, not a background image.

Neon combines violet and hot pink with cyan syntax; Fallout stays yellow-lime rather than emerald. Magma pairs molten coral-orange with cyan accents on warm charcoal. Skynet follows the Terminator 2 diagnostic view: warm-white HUD text over red-tinted black footage, with crimson accents. Skynet Dark retains a red body on near-black surfaces as a separate palette. One orange marks success, added lines, strings and the `max` thinking level there, so they stand out from the red text without leaving the family. These are color interpretations of the references, not exact scene or hardware reproductions.

Cosmic Dark keeps the gold star of Cosmos and deepens the background to a trace of blue. Rose keywords and cyan functions pick out the structure of code. The same colors mark inline code and links in Markdown. The extension sets the terminal tint while the palette is active on terminals that support OSC 11.

## Contrast and hierarchy

Pi underlines transcript matches and inverts the current one. Matches use the accent on the panel background, with a warm highlight on the two Skynet palettes. Only the current hit gets a bright fill. The scrollbar uses the palette's border and highlight colors. Thinking levels grow brighter through `xhigh`. The `max` label switches to the accent. Cosmos and Cosmic Dark use the pale highlight, because `xhigh` is already gold. Amber, Ice and Fallout use the warning yellow, because their accents sit inside the thinking ramp. Skynet Dark uses its orange for the same reason.

The palette tests load each theme through the installed Pi renderer. In 256-color mode the tests measure the indices Pi actually sends to the terminal. The table shows minimum contrast across the bundled palettes on their intended surfaces.

| Text or control | Truecolor | 256 colors |
| --- | ---: | ---: |
| Body and tool output on the page and tool panels | 7.14:1 | 5.92:1 |
| User and custom message text on their panels | 7.14:1 | 7.55:1 |
| Secondary text across all tested surfaces | 4.67:1 | 4.52:1 |
| Markdown on the page and message panels | 4.68:1 | 4.52:1 |
| Syntax on the page, messages and tool panels | 4.68:1 | 4.52:1 |
| Diff text on the page and corresponding tool panel | 5.30:1 | 4.85:1 |
| Status colors across all tested surfaces | 4.78:1 | 4.75:1 |
| Transcript search text against its background | 6.11:1 | 6.28:1 |
| Scrollbar thumb against its track | 5.49:1 | 4.58:1 |

Primary text must reach 7:1 in truecolor on its intended surfaces. The minimum for other tested pairs and for indexed color is 4.5:1. The checks include an untinted dark terminal (`#1e1e1e`) alongside each palette's page background. Results depend on the terminal's actual background and color mapping.

The chromatic palettes retain vivid body text. Skynet has a separate warm-white HUD check. The tests also protect the brightness order of border, dim, muted and body text, and keep status colors distinct.

These pairs must be at least 8 OKLab ΔE apart in truecolor and use different indices in 256-color mode:

- `max` and every other thinking level;
- strings and variables, keywords or functions;
- success and body text;
- added and unchanged diff lines.

Pi's own tool box, shown when the redesign is off, reports the outcome by its background. The success and error backgrounds are near black and must be at least 3.5 ΔE apart. This holds in truecolor only: 256-color mode has few dark colors, and in most palettes both backgrounds become the same black. The selection background must reach 1.2:1 against the page. HTML export colors must be surfaces of their own palette, and no palette keeps unused variables.

## Inspiration references

The palette combinations are original, informed by the references below.

- Cosmos takes its swatches from the cover art and pill bar of [pi-starline](https://github.com/Andy8647/pi-starline) (MIT), which are the [Catppuccin](https://github.com/catppuccin/palette) Mocha colors (MIT): crust `#11111b` for the page, surface1 `#45475a` for rules, subtext0 `#a6adc8` for secondary text, text `#cdd6f4` for the user's own messages, and the green, peach, red, yellow, blue, lavender, pink and teal pastels for status, syntax and the thinking ramp. Catppuccin's text color is too neutral for this family's vividness rule, so the body is its mauve pushed to `#ccaaff`; the panel, selection, tool bands and dim steps are derived. The star-gold accent on cool surfaces is what separates it from Cyber and Neon.

- [IBM 5150 Technical Reference (August 1981), monochrome display section](https://www.minuszerodegrees.net/manuals/IBM_5150_Technical_Reference_6025005_AUG81.pdf) and the [Centre for Computing History's IBM 5151 display entry](https://www.computinghistory.org.uk/det/39463/IBM-5151-Personal-Computer-Display/) describe the period's persistent green monochrome CRT direction behind the default palette.
- The [Cyberpunk 2077 inspired theme post on r/S24Ultra](https://www.reddit.com/r/S24Ultra/comments/1g2krv1/cyberpunk_2077_inspired_theme/) is the visual reference for black fields, dominant yellow, and cyan-blue accents. This is a community phone-theme interpretation, not an official Cyberpunk 2077 color specification.
- The [Cyberpunk2077 theme for Blender by mamane-kabirou](https://extensions.blender.org/themes/cyberpunk2077/) informs the Edgerunner variant's burgundy-red, yellow, and cyan hierarchy; only the visual direction is reused, not its XML theme code.
- The Skynet HUD interpretation references a [Terminator 2 still and discussion of the T-800 HUD](https://scifi.stackexchange.com/questions/68511/why-does-the-terminator-t-800-have-a-hud) and a [production-effects account of the film's black/white/red image process](https://www.sideshow.com/blog/how-terminator-2-achieved-iconic-special-effects). These guide the warm-white diagnostic text and red-tinted-black surfaces; no specific scene is reproduced exactly.
- [Color Hunt's neon black/purple palettes](https://colorhunt.co/palettes/neon-black-purple) and [SchemeColor's dark cyan/orange palette](https://www.schemecolor.com/dark-cyan-and-orange.php) informed Neon and Magma color studies.
- [Color Hunt: charcoal, cyan, and light neutral](https://colorhunt.co/palette/222831393e4600adb5eeeeee) and [Coolors: navy-to-cyan sequence](https://coolors.co/palette/0b132b-1c2541-3a506b-5bc0be-6fffe9) are harmony references for dark structure with crisp cyan counterpoints.
- [Coolors: muted green sequence](https://coolors.co/palette/cad2c5-84a98c-52796f-354f52-2f3e46) informs layered green surfaces, not foreground saturation; [MyColor.Space](https://mycolor.space/) is a seed-driven complementary/shade exploration tool.
