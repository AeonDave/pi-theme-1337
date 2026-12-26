# Code cards and fullscreen selection

Use Pi's normal mouse selection with the 1337 redesign active. No clipboard
watcher, extra package, shortcut or setting is needed. The existing editor
shortcut is independent. Turning the redesign off restores Pi's normal rendering
and selection.

- Sent prompts have a single `>` in a rounded accent border. Pi's user
  background, Markdown and syntax highlighting stay intact. A code fence in
  your prompt stays inside the same frame, without a second box. In fullscreen
  you can drag from border to border to copy the visible text without the frame.
- After streaming ends, completed top-level fences in assistant replies use the
  current palette. The first word of the fence info sets the label and language
  for highlighting. Common aliases expand (`py` → `python`, `ts` → `typescript`).
  Without a tag, a recognized shebang such as `#!/bin/bash` or
  `#!/usr/bin/env python3` identifies the language. Otherwise the label is
  `code`. The top edge uses the editor's rounded corners, a dim outline and
  the palette's accent for the language. In a narrow window the label switches
  to a complete short name (such as `py`) or disappears rather than showing
  half a word. Unfinished or nested fences, insufficient space, unsafe rendering
  and oversized wrapping work keep Pi's renderer.
- Select across body rows or include the title and frame. The copy contains
  selected code, not decoration. A common space/tab prefix is measured over
  the whole block, not just the highlighted subset. Deeper indentation stays.
  If you select only a header or nothing but decoration, Pi handles the selection.
- In paragraphs, headings, quotations and lists (nested, spaced out or with
  checkboxes), copy uses visible text, not Markdown delimiters. Display wraps
  rejoin and real line breaks stay, also while a reply is still streaming.
  Selections can span prose, cards and multiple messages. Whole tabs in code
  remain tabs when the source matches; partial tabs copy as selected spaces.
  Line endings are normalized to LF. If a token cannot be aligned with the final
  Markdown, the displayed spaces are safer than guessing where a tab belonged.
- Pi owns fullscreen selection, scroll coordinates, copy-on-select, clipboard
  transport and feedback. Regular terminal selection and terminal overrides
  such as Shift-drag bypass this code. Tables copy as displayed, and
  unrecognized layouts retain Pi's rendered text.

## Copying an unsent prompt

In fullscreen, drag across the text in the editor, or from the top border to
the bottom border for the visible draft. The prompt sign, spinner, rails,
centering spaces and status row stay out of the copy. Display wraps rejoin;
typed spaces, blank lines, real line breaks and literal `│` characters stay.
Folded pastes copy as the visible markers, never as hidden clipboard content.
If copy-on-select is off, use Pi's copy command (default `Ctrl+X`) after
selecting. Selecting only centering spaces leaves the clipboard unchanged.

Use `Alt+C` (or your configured `copyKey`) to copy the entire prompt, including
offscreen lines and expanded pastes. This also works in regular terminal mode,
where Pi cannot change the terminal's own mouse selection.

## Maintenance

Pi 1.12.0 exposes a Markdown transformer, but no public code-block renderer
or selection-text filter. The extension registers an identity transformer
to identify the message type and streaming state. Two reversible adapters
wrap `Markdown.render` and `TuiAltScreen.getActiveSelectionText`. They rely on
private Pi behavior, not a particular version string.

At activation the extension renders a short synthetic message, first streaming
and then complete, and checks wrapping, tab recovery, highlighting and cache
reuse. A synthetic fullscreen selection checks how Pi slices a styled wide
character. Neither check uses the user's messages, terminal or clipboard.
If either check or hook installation fails, both features stay off. The rest
of the redesign remains available. Toggle-off and shutdown restore only methods
the extension still owns. A later wrapper is left in place; on re-enable, it
must still forward the probes to the original hooks.

Painting and copying are separate. `Markdown.render` only draws frames: it
observes the **final** output of Pi's transformer chain, including Mermaid, and
shadows `renderBlock` on one component during a cache miss. Pi reuses unchanged
blocks during streaming. The final update redraws complete fences only, with
the highlighting Pi already produced. Warm frames come from Pi's own cache.

For sent prompts, `user-card.ts` replaces Pi's two blank padding rows with
the top and bottom edges. The renderer reserves two columns on each side so
Pi wraps the body itself. The narrower text may wrap sooner. Only a confirmed
user message gets the frame. The framed rows replace the component's cached
lines; Pi's returned array is not edited. Narrow windows and inline image
payloads stay unframed.

No copy data is kept for messages on screen. When a gesture copies text, each
selected message is laid out once more in a separate component at the same
width, and every block is aligned with its own unwrapped text, except blocks
with a table. The result must come from the same transformed Markdown and
match the painted rows. A message that does not match copies Pi's own text,
without affecting the others in the selection. This
runs the transformers once more, as every resize does. The handler slices
styled rows with Pi's own column helper before removing ANSI, so adjacent
styled Unicode runs keep their boundaries.
For transcript copies, Pi's native result is authoritative. If the selected cells
do not reproduce that result, the layout cannot be verified, the selection
is not a continuous span or the cleaned selection would be empty, the adapter
returns Pi's own text. This also keeps a frame-only selection from falling
through to whole-reply copy.

Draft selections use screen coordinates rather than transcript coordinates.
The adapter checks the mounted editor, dock clipping and selected screen rows
against the last frame. Only on copy does the editor align its visible rows with
`getLines()`, using the painted cursor and `getCursor()` when scrolled. It does
not rewrap input or read private editor state. Pi normally trims a selection
of spaces to `undefined`. The adapter keeps selected indentation but returns an
empty string for padding alone. Pi then knows a selection exists and does not
copy the last reply instead. Overlays, selections extending outside the editor
and ambiguous alignments keep Pi's native behavior.

These checks do not guarantee compatibility with future releases. When
updating the pinned development SDK, recheck both contracts on the new host.

Run the regular suite and, for the explicit cache-collection check:

```sh
node --expose-gc --import tsx --test test/mouse-copy.test.ts
```

The test drives mouse press, drag and release through Pi's fullscreen renderer
and checks its clipboard callback. For a live check, load only this package
in a disposable Pi profile. Drag across a wrapped paragraph, nested code with a
blank line and a literal rail, and a long unbroken line. Paste into plain text;
repeat after a pause and resize. Check both directions and toggle the redesign
off. A simulated terminal does not test the OS clipboard.
