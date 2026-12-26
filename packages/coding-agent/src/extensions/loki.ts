import { basename } from "node:path";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { VERSION } from "../config.ts";
import type { ExtensionAPI } from "../core/extensions/types.ts";

/** Loki's presentation stays separate from the agent loop and tool contracts. */
export default function lokiExtension(pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		ctx.ui.setHeader((_tui, theme) => ({
			invalidate() {},
			render(width) {
				return [
					truncateToWidth(`${theme.fg("accent", theme.bold("loki"))} ${theme.fg("dim", `v${VERSION}`)}`, width),
					truncateToWidth(theme.fg("muted", "Local coding agent · /model · /settings · /resume · /quit"), width),
				];
			},
		}));
		ctx.ui.setFooter((tui, theme, data) => {
			const unsubscribe = data.onBranchChange(() => tui.requestRender());
			return {
				dispose: unsubscribe,
				invalidate() {},
				render(width) {
					const branch = data.getGitBranch();
					const usage = ctx.getContextUsage();
					const context = usage?.percent == null ? "context —" : `context ${Math.round(usage.percent)}%`;
					const state = ctx.isIdle() ? "ready" : "working";
					return [
						truncateToWidth(
							theme.fg("muted", `${basename(ctx.cwd)}${branch ? ` (${branch})` : ""} · ${state}`),
							width,
						),
						truncateToWidth(
							theme.fg(
								"dim",
								`${ctx.model?.id ?? "no model"} · ${context} · thinking ${ctx.thinkingLevel ?? "off"}`,
							),
							width,
						),
						...Array.from(data.getExtensionStatuses().values(), (status) => truncateToWidth(status, width)),
					];
				},
			};
		});
	});
}
