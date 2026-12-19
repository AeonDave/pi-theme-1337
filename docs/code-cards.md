# Code cards and fullscreen selection

Use Pi's normal mouse selection with the 1337 redesign active. No clipboard
watcher, extra package, shortcut or setting is needed. The existing editor
shortcut is independent. Turning the redesign off restores Pi's normal rendering
and selection.

- Completed top-level fenced blocks in assistant replies use the current palette.
  Unfinished or nested fences, insufficient space, unsafe rendering and oversized
  wrapping work keep Pi's renderer.
- Select across body rows or include the title and frame. The copy contains
  selected code, not decoration. A common space/tab prefix is measured over
  the whole block, not just the highlighted subset. Deeper indentation stays.
- In paragraphs, headings and simple lists the copied text follows visible
  inline formatting, not Markdown delimiters. Real line breaks survive reflow.
  Selections can span prose, cards and multiple messages. Whole tabs in code
  remain tabs when the source matches; partial tabs copy as selected spaces.
- Pi owns fullscreen selection, scroll coordinates, copy-on-select, clipboard
  transport and feedback. Regular terminal selection and terminal overrides
  such as Shift-drag bypass this code. Unrecognized layouts, tables and complex
  nested structures retain Pi's rendered text.

## Maintenance

Pi 1.10.0 has no public code-block renderer or selection-text filter. The
extension observes the Markdown context without transforming the source.
The guarded adapter records logical text and cell offsets alongside the painted
rows. Pi's token and block caches are weak: they may disappear even as Pi keeps
showing the same rows. The selection handler consults the current scroll layout
and the per-component row map, never those weak caches. It uses Pi's own
grapheme-aware endpoints. The adapters are disabled on other versions and
restore their methods on toggle-off or shutdown without replacing later owners.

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
