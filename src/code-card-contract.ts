/** Geometry for one rendered block, not a registry keyed by displayed text. */
export const CODE_CARD_LAYOUT = Symbol.for("pi1337.code-card-layout.v1");

export type CodeCardRow = {
  /** Index in this block's rendered lines (header is line zero). */
  line: number;
  /** UTF-16 offsets in the host's tab-normalized code token text. */
  start: number;
  end: number;
  /** Terminal cells preceding actual source content, including Markdown padding. */
  left: number;
};

export type CodeCardLayout = {
  version: 1;
  width: number;
  paddingX: number;
  /** Exact native token text, not transformed Markdown or a host-cache reference. */
  body: string;
  rows: readonly CodeCardRow[];
};

export type CodeCardMetrics = {
  visibleWidth(text: string): number;
  sliceByColumn(text: string, start: number, width: number, strict?: boolean): string;
  truncateToWidth(text: string, width: number, ellipsis?: string): string;
  stripAnsi(text: string): string;
};

export type CodeCardInput = {
  body: string;
  highlighted: readonly string[];
  language?: string;
  width: number;
  paddingX: number;
  border(text: string): string;
  metrics: CodeCardMetrics;
};

export type CodeCard = { lines: string[]; layout: CodeCardLayout };

export type CodeCardRendererDependencies = {
  Markdown: unknown;
  TuiAltScreen?: unknown;
  currentTui?(): unknown;
  version: unknown;
  metrics: CodeCardMetrics;
  /** Current redesign/TUI lifecycle, never inferred from a palette name. */
  isActive(): boolean;
  /** Invalidate the current transcript while its TUI handle still exists. */
  invalidate(): void;
};

export type CodeCardRenderer = {
  /** Identity transformer: it observes context but MUST return text unchanged. */
  observe(text: string, context: { messageType: string; isStreaming: boolean }): string;
  enable(): { ok: boolean; reason?: string };
  disable(): void;
  dispose(): void;
};
