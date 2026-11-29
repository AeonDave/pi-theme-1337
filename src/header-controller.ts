/**
 * Public `setHeader` adapter for the pure startup header.
 *
 * Ownership is learned when Pi invokes our factory. Pi disposes a custom header
 * before replacing it; that notification lets clear() avoid removing a header
 * another extension installed later. Pi exposes no getter for the current
 * custom header, so disposal is the public ownership signal.
 */

import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { renderHeader } from "./header.ts";

export interface HeaderControllerOptions {
	maxWidth?: number;
	minMargin?: number;
}

type HeaderContext = Pick<ExtensionContext, "cwd" | "ui">;

/** Owns installation and safe removal of this extension's custom header. */
export function createHeaderController(options: HeaderControllerOptions = {}) {
	let ui: HeaderContext["ui"] | undefined;
	let generation = 0;
	let ownedGeneration: number | undefined;

	return {
		install(ctx: HeaderContext): void {
			ui = ctx.ui;
			const thisGeneration = ++generation;
			ctx.ui.setHeader((_tui, factoryTheme) => {
				ownedGeneration = thisGeneration;
				return {
					render(width: number): string[] {
						const theme: Theme = ctx.ui.theme ?? factoryTheme;
						return renderHeader({
							width,
							maxWidth: options.maxWidth,
							minMargin: options.minMargin,
							palette: theme.name ?? "system",
							cwd: ctx.cwd,
							fg: (role, text) => theme.fg(role, text),
						});
					},
					invalidate(): void {},
					dispose(): void {
						if (ownedGeneration === thisGeneration) ownedGeneration = undefined;
					},
				};
			});
		},

		clear(): void {
			if (ownedGeneration === undefined || !ui) return;
			ownedGeneration = undefined;
			ui.setHeader(undefined);
		},
	};
}
