import assert from "node:assert/strict";
import { test } from "node:test";
import { Markdown, sliceByColumn, truncateToWidth, visibleWidth, type MarkdownTheme } from "@earendil-works/pi-tui";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { AssistantMessageComponent } from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/assistant-message.js";
import { createCodeCardRenderer } from "../src/code-card-renderer.ts";
import { CODE_CARD_LAYOUT } from "../src/code-card-contract.ts";
import { stripAnsi } from "../src/width.ts";

const identity = (s: string) => s;
const metrics = { sliceByColumn, truncateToWidth, visibleWidth, stripAnsi };
const source = "```python\nif ready:\n\tprint('yes')\n```";
const normalized = "```python\nif ready:\n   print('yes')\n```";
const message = (text: string) => ({ role: "assistant", content: [{ type: "text", text }], api: "", provider: "", model: "", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 0 } as ConstructorParameters<typeof AssistantMessageComponent>[0]);
function theme(highlightCode?: MarkdownTheme["highlightCode"]): MarkdownTheme {
 return { heading: identity, link: identity, linkUrl: identity, code: identity, codeBlock: identity, codeBlockBorder: identity, quote: identity, quoteBorder: identity, hr: identity, listBullet: identity, bold: identity, italic: identity, strikethrough: identity, underline: identity, highlightCode };
}
type Cache = { text: string; cachedLines: readonly string[]; cachedTokens: WeakRef<{source: string; tokens: Array<{type: string; raw: string; text?: string}>}>; blocks: WeakRef<Map<string, {lines: readonly string[]; [CODE_CARD_LAYOUT]?: {body: string}}>> };
function markdownOf(component: AssistantMessageComponent): Cache {
 const slots = (component as unknown as { markdownSlots: Array<{markdown: Markdown}> }).markdownSlots;
 assert.equal(slots.length, 1);
 assert.equal(slots[0].markdown.constructor, Markdown, "adapter must patch the constructor used by the real assistant");
 return slots[0].markdown as unknown as Cache;
}
function rows(component: AssistantMessageComponent) { return component.render(60).map(stripAnsi); }

test("real assistant transformer, cache provenance, highlighting and reversible warm lifecycle", () => {
 let active = true, invalidations = 0, highlights = 0, observations = 0;
 let component: AssistantMessageComponent;
 const adapter = createCodeCardRenderer({ Markdown, version: VERSION, metrics, isActive: () => active, invalidate: () => { invalidations++; component?.invalidate(); } });
 try {
  assert.equal(adapter.enable().ok, true);
  const transform = (text: string, context: {messageType: string; isStreaming: boolean}) => { observations++; assert.equal(context.messageType, "assistant"); return adapter.observe(text, context); };
  component = new AssistantMessageComponent(message(source), false, theme((code) => { highlights++; return code.split("\n"); }), "", 1, [transform]);
  const md = markdownOf(component);
  const first = rows(component);
  assert.ok(observations > 0, "public observer invoked during actual Markdown render");
  assert.ok(first.some(line => /╭─ python /.test(line)), JSON.stringify(first));
  assert.ok(first.some(line => line.includes("│ if ready:")), JSON.stringify(first));
  assert.equal(md.text, source);
  const cache = md.cachedTokens.deref(), blocks = md.blocks.deref();
  assert.ok(cache && blocks);
  assert.equal(cache.source, normalized);
  const token = cache.tokens.find(t => t.type === "code"); assert.ok(token);
  assert.equal(token.text, "if ready:\n   print('yes')");
  const block = blocks.get(token.raw); assert.ok(block);
  assert.equal(block[CODE_CARD_LAYOUT]?.body, token.text);
  assert.equal(highlights, 1);
  const before = [...md.cachedLines]; Object.freeze(md.cachedLines);
  assert.deepEqual(rows(component), first); assert.deepEqual(md.cachedLines, before); assert.equal(highlights, 1);
  active = false; adapter.disable(); component.invalidate();
  const stock = rows(component); assert.ok(!stock.some(line => line.includes("╭─ python"))); assert.notDeepEqual(stock, first);
  active = true; assert.equal(adapter.enable().ok, true); component.invalidate();
  assert.deepEqual(rows(component), first); assert.ok(invalidations > 0);
 } finally { adapter.dispose(); }
});

test("streaming stays native until complete; unsupported contexts remain stock", () => {
 let component: AssistantMessageComponent;
 const adapter = createCodeCardRenderer({ Markdown, version: VERSION, metrics, isActive: () => true, invalidate: () => component?.invalidate() });
 try {
  assert.equal(adapter.enable().ok, true);
  component = new AssistantMessageComponent(undefined, false, theme(), "", 1, [adapter.observe]);
  component.updateContent(message(source)!, true);
  const streaming = rows(component); assert.ok(!streaming.some(line => line.includes("╭─ python")));
  component.updateContent(message(source)!, false); component.invalidate();
  assert.ok(rows(component).some(line => line.includes("╭─ python")));
  for (const text of ["```python\nunfinished", "> ```python\n> x\n> ```", "    indented code"]) {
   const native = new AssistantMessageComponent(message(text), false, theme());
   const candidate = new AssistantMessageComponent(message(text), false, theme(), "", 1, [adapter.observe]);
   assert.deepEqual(rows(candidate), rows(native), text);
  }
 } finally { adapter.dispose(); }
});

test("malformed version and absent host hook never change the real native output", () => {
 const native = new AssistantMessageComponent(message(source), false, theme());
 const expected = rows(native);
 for (const [ctor, version] of [[Markdown, "not-a-version"], [class {}, VERSION]] as const) {
  const adapter = createCodeCardRenderer({ Markdown: ctor, version, metrics, isActive: () => true, invalidate() {} });
  try {
   assert.equal(adapter.enable().ok, false);
   const candidate = new AssistantMessageComponent(message(source), false, theme(), "", 1, [adapter.observe]);
   assert.deepEqual(rows(candidate), expected);
  } finally { adapter.dispose(); }
 }
});

test("missing transformer and unknown background style preserve stock, native errors propagate", () => {
 const adapter = createCodeCardRenderer({ Markdown, version: VERSION, metrics, isActive: () => true, invalidate() {} });
 try {
  assert.equal(adapter.enable().ok, true);
  const noTransform = new Markdown(source, 1, 0, theme());
  const baseline = noTransform.render(60).map(stripAnsi);
  assert.ok(!baseline.some(line => line.includes("╭─ python")));
  const background = new Markdown(source, 1, 0, theme(), { bgColor: s => `\x1b[45m${s}\x1b[49m` }, { transform: (text) => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
  const nativeBg = new Markdown(source, 1, 0, theme(), { bgColor: s => `\x1b[45m${s}\x1b[49m` });
  assert.deepEqual(background.render(60), nativeBg.render(60));
  const failure = new Error("native highlighter failure");
  let highlightFailures = 0;
  const broken = new Markdown(source, 1, 0, theme(() => { highlightFailures++; throw failure; }), undefined, { transform: text => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
  assert.throws(() => broken.render(60), error => error === failure);
  assert.equal(highlightFailures, 1, "native callback errors must not be retried through fallback");
  let styleFailures = 0;
  const brokenTheme = theme();
  brokenTheme.codeBlock = () => { styleFailures++; throw failure; };
  const brokenStyle = new Markdown(source, 1, 0, brokenTheme, undefined, { transform: text => adapter.observe(text, {messageType: "assistant", isStreaming: false}) });
  assert.throws(() => brokenStyle.render(60), error => error === failure);
  assert.equal(styleFailures, 1);
 } finally { adapter.dispose(); }
});

test("dispose does not overwrite a later prototype wrapper", () => {
 const proto = Markdown.prototype as unknown as {render: (...args: any[]) => readonly string[]};
 const original = proto.render;
 const adapter = createCodeCardRenderer({ Markdown, version: VERSION, metrics, isActive: () => true, invalidate() {} });
 try {
  assert.equal(adapter.enable().ok, true);
  const previous = proto.render;
  const later = function(this: unknown, ...args: any[]) { return previous.apply(this, args); };
  proto.render = later; adapter.dispose(); assert.equal(proto.render, later);
 } finally { proto.render = original; adapter.dispose(); }
});
