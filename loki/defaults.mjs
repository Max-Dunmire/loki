import { homedir } from "node:os";
import { join } from "node:path";

export const SOURCE_MODEL = "huihui_ai/qwen3.5-abliterated:9b";
export const MODEL = "loki-qwen3.5:9b";
export const CONTEXT = 16384;
export const DEFAULT_URL = "http://127.0.0.1:11435";

export function paths(env = process.env) {
	const home = env.LOKI_HOME || join(homedir(), ".loki");
	return {
		home,
		agent: env.LOKI_CODING_AGENT_DIR || join(home, "agent"),
		models: join(home, "ollama", "models"),
		log: join(home, "ollama", "server.log"),
		url: (env.LOKI_OLLAMA_URL || DEFAULT_URL).replace(/\/$/, ""),
	};
}

export function defaults(url) {
	return {
		models: {
			providers: {
				ollama: {
					baseUrl: `${url}/v1`,
					api: "openai-completions",
					apiKey: "ollama",
					models: [{
						id: MODEL,
						name: "Loki · Qwen3.5 9B abliterated",
						reasoning: true,
						input: ["text"],
						contextWindow: CONTEXT,
						maxTokens: 4096,
						cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
						samplingParams: { temperature: 0.7, top_p: 0.8 },
						samplingParamsByThinkingLevel: { off: { enable_thinking: false } },
						compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
					}],
				},
			},
		},
		settings: {
			defaultProvider: "ollama",
			defaultModel: MODEL,
			defaultThinkingLevel: "off",
			defaultTools: ["read", "bash", "edit", "write", "grep", "find", "ls"],
			compaction: { enabled: true, reserveTokens: 4096, keepRecentTokens: 4096 },
			branchSummary: { reserveTokens: 4096 },
			cacheWarming: "off",
			httpIdleTimeoutMs: 45 * 60 * 1000,
			enableInstallTelemetry: false,
			enableAnalytics: false,
			quietStartup: "header",
			theme: "loki",
			tuiMode: "regular",
			extensions: ["-builtin:llama.cpp"],
		},
	};
}

export function fillMissing(existing, fallback) {
	const result = { ...existing };
	for (const [key, value] of Object.entries(fallback)) {
		if (result[key] === undefined) result[key] = value;
		else if (value && typeof value === "object" && !Array.isArray(value)) {
			if (result[key] && typeof result[key] === "object" && !Array.isArray(result[key])) {
				result[key] = fillMissing(result[key], value);
			}
		}
	}
	return result;
}
