import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getBundledModels } from "@oh-my-pi/pi-catalog/models";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import presetScope from "../../index.ts";

const CONFIG = `
defaultThinkingLevel: medium
modelRoles:
  default: anthropic/claude-sonnet-4-5
  smol: anthropic/claude-haiku-4-5
modelPresets:
  fast:
    modelRoles:
      default: anthropic/claude-haiku-4-5:low
      web: exa/search
    defaultThinkingLevel: high
  deep:
    modelRoles:
      default: anthropic/claude-opus-4-5
    defaultThinkingLevel: xhigh
  plain:
    modelRoles:
      default: anthropic/claude-sonnet-4-5
  inherit:
    modelRoles:
      default: anthropic/claude-sonnet-4-5:inherit
    defaultThinkingLevel: high
  ghost:
    modelRoles:
      default: nowhere/no-such-model
  broken:
    modelRoles: 3
`;

type Notice = { message: string; level: string };
type Entry = { type: "custom"; customType: string; data: unknown };
type Handler = (event: unknown, ctx: ExtensionContext) => unknown;
type Command = {
	handler: (args: string, ctx: ExtensionContext) => Promise<void>;
	getArgumentCompletions: (prefix: string) => { value: string; description?: string }[] | null;
};

interface Harness {
	dir: string;
	settings: Settings;
	notices: Notice[];
	entries: Entry[];
	models: string[];
	levels: string[];
	selections: (string | undefined)[];
	apiKey: boolean;
	hasUI: boolean;
	ctx: ExtensionContext;
	handlers: Map<string, Handler>;
	run(args: string): Promise<void>;
	complete(prefix: string): { value: string; description?: string }[] | null;
	emit(event: string): Promise<void>;
	disk(): string;
	last(): Notice;
}

let dirs: string[] = [];

async function harness(config = CONFIG, overlay?: string): Promise<Harness> {
	const dir = mkdtempSync(join(tmpdir(), "omp-session-presets-"));
	dirs.push(dir);
	writeFileSync(join(dir, "config.yml"), config);
	const configFiles: string[] = [];
	if (overlay !== undefined) {
		configFiles.push(join(dir, "overlay.yml"));
		writeFileSync(join(dir, "overlay.yml"), overlay);
	}
	const settings = await Settings.loadIsolated({ agentDir: dir, cwd: dir, configFiles });
	const available = getBundledModels("anthropic");
	let command: Command | undefined;
	const handlers = new Map<string, Handler>();

	const h = {
		dir,
		settings,
		notices: [] as Notice[],
		entries: [] as Entry[],
		models: [] as string[],
		levels: [] as string[],
		selections: [] as (string | undefined)[],
		apiKey: true,
		hasUI: true,
		handlers,
	} as Harness;

	const pi = {
		pi: { settings },
		setLabel() {},
		on(event: string, handler: Handler) {
			handlers.set(event, handler);
		},
		registerCommand(name: string, options: Command) {
			expect(name).toBe("preset");
			command = options;
		},
		appendEntry(customType: string, data: unknown) {
			h.entries.push({ type: "custom", customType, data });
		},
		async setModel(model: { provider: string; id: string }) {
			if (!h.apiKey) return false;
			h.models.push(`${model.provider}/${model.id}`);
			return true;
		},
		setThinkingLevel(level: string) {
			h.levels.push(level);
		},
	};

	h.ctx = {
		get hasUI() {
			return h.hasUI;
		},
		agent: { kind: "main" },
		models: { list: () => available },
		sessionManager: { getBranch: () => h.entries },
		ui: {
			notify(message: string, level: string) {
				h.notices.push({ message, level });
			},
			async select() {
				return h.selections.shift();
			},
		},
	} as unknown as ExtensionContext;

	presetScope(pi as unknown as ExtensionAPI);
	h.run = args => command!.handler(args, h.ctx);
	h.complete = prefix => command!.getArgumentCompletions(prefix);
	h.emit = async event => {
		await handlers.get(event)!({ type: event }, h.ctx);
	};
	h.disk = () => readFileSync(join(dir, "config.yml"), "utf8");
	h.last = () => h.notices.at(-1)!;
	return h;
}

const thinking = (settings: Settings) => lookup("defaultThinkingLevel")!.get(settings);

beforeEach(() => {
	dirs = [];
});

afterEach(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("session scope", () => {
	test("binds the preset to the session and leaves config.yml untouched", async () => {
		const h = await harness();
		const before = h.disk();
		await h.run("fast --scope session");

		expect(h.last()).toEqual({
			message: 'Applied preset "fast" for session: anthropic/claude-haiku-4-5, thinking low',
			level: "info",
		});
		expect(h.settings.getModelRoles()).toEqual({
			default: "anthropic/claude-haiku-4-5:low",
			smol: "anthropic/claude-haiku-4-5",
			web: "exa/search",
		});
		expect(h.settings.sessionModelPreset).toEqual({ preset: "fast" });
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
		expect(thinking(h.settings)).toBe("high");
		expect(h.models).toEqual(["anthropic/claude-haiku-4-5"]);
		expect(h.levels).toEqual(["low"]);
		expect(h.entries.map(entry => entry.data)).toEqual([{ name: "fast" }]);

		await h.settings.flush();
		expect(h.disk()).toBe(before);
	});

	test("a second session preset replaces the first one", async () => {
		const h = await harness();
		await h.run("fast --scope session");
		await h.run("deep --scope=session");

		expect(h.settings.getModelRoles()).toEqual({
			default: "anthropic/claude-opus-4-5",
			smol: "anthropic/claude-haiku-4-5",
		});
		expect(h.settings.sessionModelPreset).toEqual({ preset: "deep" });
		expect(thinking(h.settings)).toBe("xhigh");
		expect(h.levels.at(-1)).toBe("xhigh");
	});

	test("launch role overrides are dropped", async () => {
		const h = await harness();
		h.settings.overrideModelRoles({ default: "anthropic/claude-opus-4-5", smol: "anthropic/claude-opus-4-5" });
		await h.run("plain --scope session");

		expect(h.settings.getModelRoles()).toEqual({
			default: "anthropic/claude-sonnet-4-5",
			smol: "anthropic/claude-haiku-4-5",
		});
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
	});

	test("a preset without a thinking level drops the previous session level", async () => {
		const h = await harness();
		await h.run("fast --scope session");
		await h.run("plain --scope session");

		expect(thinking(h.settings)).toBe("medium");
		expect(h.levels.at(-1)).toBe("medium");
	});

	test(":inherit keeps the level setModel applied", async () => {
		const h = await harness();
		await h.run("inherit --scope session");

		expect(h.models).toEqual(["anthropic/claude-sonnet-4-5"]);
		expect(h.levels).toEqual([]);
		expect(h.last().message).toBe('Applied preset "inherit" for session: anthropic/claude-sonnet-4-5');
	});
});

describe("global scope", () => {
	test("persists the preset as the default for new sessions", async () => {
		const h = await harness();
		await h.run("deep --scope global");
		await h.settings.flush();

		expect(h.last().level).toBe("info");
		expect(h.settings.getModelRoles()).toEqual({
			default: "anthropic/claude-opus-4-5",
			smol: "anthropic/claude-haiku-4-5",
		});
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
		expect(h.settings.sessionModelPreset).toEqual({ preset: "deep" });
		expect(h.disk()).toContain("modelPreset: deep");
		expect(h.disk()).toContain("defaultThinkingLevel: medium");
		expect(h.entries.map(entry => entry.data)).toEqual([{ name: null }]);
	});

	test("releases an earlier session preset", async () => {
		const h = await harness();
		await h.run("fast --scope session");
		await h.run("plain --scope global");
		await h.settings.flush();

		expect(h.settings.getModelRoles()).toEqual({
			default: "anthropic/claude-sonnet-4-5",
			smol: "anthropic/claude-haiku-4-5",
		});
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
		expect(thinking(h.settings)).toBe("medium");
		expect(h.disk()).toContain("modelPreset: plain");
	});
});

describe("failures write nothing", () => {
	test("malformed preset", async () => {
		const h = await harness();
		await h.run("broken --scope session");

		expect(h.last()).toEqual({
			message: 'Preset "broken" is malformed: `modelRoles` is missing or not a mapping',
			level: "error",
		});
		expect(h.settings.getModelRoleProvenance("default")).toBe("global");
		expect(h.entries).toEqual([]);
	});

	test("default role that does not resolve", async () => {
		const h = await harness();
		const before = h.disk();
		await h.run("ghost --scope global");
		await h.settings.flush();

		expect(h.last()).toEqual({
			message: 'Preset "ghost" not applied: default role does not resolve: nowhere/no-such-model',
			level: "error",
		});
		expect(h.disk()).toBe(before);
		expect(h.entries).toEqual([]);
	});

	test("unknown preset name", async () => {
		const h = await harness();
		await h.run("nope --scope session");

		expect(h.last().level).toBe("error");
		expect(h.last().message).toStartWith("Preset not found: nope. Available: broken, deep, fast");
	});

	test("bad arguments", async () => {
		const h = await harness();
		await h.run("fast --scope everywhere");
		expect(h.last().level).toBe("warning");
		await h.run("fast deep");
		expect(h.last().level).toBe("warning");
		expect(h.entries).toEqual([]);
	});

	test("no scope without a UI", async () => {
		const h = await harness();
		h.hasUI = false;
		await h.run("fast");

		expect(h.last()).toEqual({ message: "Preset not applied: no scope selected", level: "warning" });
		expect(h.entries).toEqual([]);
	});
});

test("reports when the model cannot be switched", async () => {
	const h = await harness();
	h.apiKey = false;
	await h.run("deep --scope session");

	expect(h.last().level).toBe("error");
	expect(h.last().message).toBe(
		'Preset "deep" roles applied for session, but the model was not switched: no API key for anthropic/claude-opus-4-5',
	);
	expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
});

test("picker asks for the preset, then the scope", async () => {
	const h = await harness();
	h.selections.push("deep", "session");
	await h.run("");

	expect(h.last().message).toStartWith('Applied preset "deep" for session');
	expect(h.selections).toEqual([]);
});

test("list and current", async () => {
	const h = await harness();
	await h.run("list");
	expect(h.last().message).toBe("Model presets: broken, deep, fast, ghost, inherit, plain");

	await h.run("current");
	expect(h.last().message).toBe("Session preset: none; default role: anthropic/claude-sonnet-4-5 (global)");

	await h.run("fast --scope session");
	await h.run("current");
	expect(h.last().message).toBe("Session preset: fast; default role: anthropic/claude-haiku-4-5:low (runtime)");
});

test("completes preset names with a description", async () => {
	const h = await harness();
	expect(h.complete("f")).toEqual([
		{
			value: "fast",
			label: "fast",
			description: "anthropic/claude-haiku-4-5:low, high, 2 roles, global",
		} as never,
	]);
	expect(h.complete("deep ")).toBeNull();
	expect(h.complete("zzz")).toBeNull();
});

describe("role aliases and other layers", () => {
	const ALIASES = `
modelRoles:
  default: anthropic/claude-sonnet-4-5
  smol: anthropic/claude-haiku-4-5
modelPresets:
  aliased:
    modelRoles:
      default: "@reviewer"
      reviewer: anthropic/claude-opus-4-5
  broken-alias:
    modelRoles:
      default: "@smol"
      smol: nowhere/no-such-model
`;

	test("an alias in the default role resolves against the preset's roles", async () => {
		const h = await harness(ALIASES);
		await h.run("aliased --scope session");

		expect(h.last().level).toBe("info");
		expect(h.models).toEqual(["anthropic/claude-opus-4-5"]);
	});

	test("an alias the preset breaks is rejected before anything is written", async () => {
		const h = await harness(ALIASES);
		const before = h.disk();
		await h.run("broken-alias --scope global");
		await h.settings.flush();

		expect(h.last()).toEqual({
			message: 'Preset "broken-alias" not applied: default role does not resolve: @smol',
			level: "error",
		});
		expect(h.disk()).toBe(before);
		expect(h.entries).toEqual([]);
	});

	test("global switches to the default role a higher layer still decides, and says so", async () => {
		const h = await harness(CONFIG, "modelRoles:\n  default: anthropic/claude-haiku-4-5\n");
		await h.run("deep --scope global");

		expect(h.models).toEqual(["anthropic/claude-haiku-4-5"]);
		expect(h.last().message).toBe(
			'Applied preset "deep" for global: anthropic/claude-haiku-4-5, thinking xhigh (default role set by the overlay layer)',
		);
	});

	test("global leaves a launch thinking override alone when no session preset was applied", async () => {
		const h = await harness();
		lookup("defaultThinkingLevel")!.override(h.settings, "low" as never);
		await h.run("plain --scope global");

		expect(thinking(h.settings)).toBe("low");
	});
});

describe("session events", () => {
	test("re-apply the session preset recorded in the transcript", async () => {
		const h = await harness();
		h.entries.push({ type: "custom", customType: "preset-scope", data: { name: "deep" } });
		await h.emit("session_start");

		expect(h.settings.getModelRole("default")).toBe("anthropic/claude-opus-4-5");
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
		expect(h.models).toEqual([]);
	});

	test("release this process's session preset in a session without one", async () => {
		const h = await harness();
		await h.run("fast --scope session");
		h.entries.length = 0;
		await h.emit("session_switch");

		expect(h.settings.getModelRole("default")).toBe("anthropic/claude-sonnet-4-5");
		expect(h.settings.getModelRoleProvenance("default")).toBe("global");
		expect(thinking(h.settings)).toBe("medium");
	});

	test("release this process's session preset when the recorded one is gone", async () => {
		const h = await harness();
		await h.run("fast --scope session");
		h.entries.length = 0;
		h.entries.push({ type: "custom", customType: "preset-scope", data: { name: "deleted" } });
		await h.emit("session_switch");

		expect(h.last()).toEqual({ message: 'Session preset "deleted" is no longer available', level: "warning" });
		expect(h.settings.getModelRoleProvenance("default")).toBe("global");
		expect(thinking(h.settings)).toBe("medium");
	});

	test("leave launch overrides alone when the session never had a session preset", async () => {
		const h = await harness();
		h.settings.overrideModelRoles({ default: "anthropic/claude-opus-4-5" });
		h.entries.push({ type: "custom", customType: "preset-scope", data: { name: null } });
		await h.emit("session_start");

		expect(h.settings.getModelRole("default")).toBe("anthropic/claude-opus-4-5");
		expect(h.settings.getModelRoleProvenance("default")).toBe("runtime");
	});

	test("ignore subagents", async () => {
		const h = await harness();
		h.entries.push({ type: "custom", customType: "preset-scope", data: { name: "deep" } });
		(h.ctx as { agent: { kind: string } }).agent = { kind: "sub" };
		await h.emit("session_start");

		expect(h.settings.getModelRoleProvenance("default")).toBe("global");
	});
});
