/** One entry per body row, in display order. UTF-16 offsets into the normalized token. */
export type CodeCardRow = { start: number; end: number };

export type CodeCardLayout = {
	body: string;
	/** Markdown margin, rail and gutter occupy the same columns on every row. */
	left: number;
	rows: readonly CodeCardRow[];
};

export type CodeCardMetrics = {
	visibleWidth(text: string): number;
	sliceByColumn(text: string, start: number, width: number, strict?: boolean): string;
	stripAnsi(text: string): string;
};

export type CodeCardStyle = {
	border(text: string): string;
	label(text: string): string;
};

export type TranscriptStyle = CodeCardStyle & { userBorder(text: string): string };

export type CodeCardInput = CodeCardStyle & {
	body: string;
	/** Called once, only after the body, language and viewport pass preflight. */
	highlight(body: string, language?: string): readonly string[];
	language?: string;
	width: number;
	paddingX: number;
	metrics: CodeCardMetrics;
};

export type CodeCard = { lines: string[]; layout: CodeCardLayout };

export type CodeCardRendererDependencies = {
	Markdown: unknown;
	TuiAltScreen?: unknown;
	currentTui?(): unknown;
	metrics: CodeCardMetrics;
	/** Current redesign/TUI lifecycle, never inferred from a palette name. */
	isActive(): boolean;
};

export type CodeCardRenderer = {
	/** Identity transformer: it observes context but MUST return text unchanged. */
	observe(text: string, context: { messageType: string; isStreaming: boolean }): string;
	enable(style: TranscriptStyle): { ok: boolean; reason?: string };
	disable(): void;
	dispose(): void;
};
