/**
 * `/preset` - apply an existing `modelPresets` entry to this session, or make it
 * the default new sessions start on.
 *
 * Built on the omp 19.6.1 session-preset API: a session preset binds a preset by
 * name, so roles come from `modelPresets.<name>` live, omitted roles fall back to
 * `modelRoles`, and `modelPreset` in config is what new sessions start on.
 *
 *   session  bind this session to the preset; nothing is written to config.yml,
 *            plus a custom transcript entry so a resumed session re-applies it.
 *   global   bind this session and write `modelPreset`, the default new sessions
 *            start on (the same write `/modelpreset switch` makes).
 *
 * Usage:
 *   /preset [<name>] [--scope session|global]   pick / apply, asks scope when omitted
 *   /preset list
 *   /preset current
 *
 * A running process loads extension code once; restart omp after editing this
 * file (`/reload-plugins` does not replace it).
 */
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { getModelPreset, getModelPresetNames } from "@oh-my-pi/pi-coding-agent/config/model-presets";
import { resolveModelRoleValue } from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import { cfgModelPreset, type ModelPreset } from "@oh-my-pi/pi-coding-agent/config/model-settings";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import type { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";

const SESSION_ENTRY = "preset-scope";
const USAGE = "Usage: /preset [<name>] [--scope session|global] | list | current";
const MIN_OMP = "19.6.1";

type Scope = "session" | "global";
type ThinkingLevel = Parameters<ExtensionAPI["setThinkingLevel"]>[0];
type PresetSource = "runtime" | "overlay" | "project" | "global";

type PresetLookup =
	| { kind: "found"; preset: ModelPreset; source: PresetSource }
	| { kind: "missing" }
	| { kind: "invalid"; reason: string };

interface SessionMarker {
	name: string | null;
}

function readPreset(settings: Settings, name: string): PresetLookup {
	const found = getModelPreset(settings, name);
	if (found.kind !== "found") return found;
	const source = settings.getOwnedModelPreset(name)?.source ?? "global";
	return { kind: "found", preset: found.preset, source };
}

/** One-line picker description: default selector, thinking level, role count, layer. */
function describePreset(settings: Settings, name: string): string {
	const found = readPreset(settings, name);
	if (found.kind === "missing") return "missing";
	if (found.kind === "invalid") return `malformed: ${found.reason}`;
	const roles = found.preset.modelRoles;
	const level = found.preset.defaultThinkingLevel;
	const levelText = level && !roles.default?.endsWith(`:${level}`) ? `, ${level}` : "";
	const count = Object.keys(roles).length;
	return `${roles.default ?? "no default role"}${levelText}, ${count} ${count === 1 ? "role" : "roles"}, ${found.source}`;
}

/**
 * Drop `--preset`/`--model`/`--smol` launch role overrides so the layers below
 * (here the session preset) decide every role, as `/modelpreset switch` does.
 * A null tombstone cannot be expressed through `overrideModelRoles`, which
 * ignores falsy values, so role overrides are cleared one by one.
 */
function dropRuntimeOverrides(settings: Settings): void {
	for (const role of Object.keys(settings.getModelRoles())) settings.clearModelRoleOverride(role);
}

/**
 * Apply the preset's thinking level, or drop the session overrides when it has
 * none (`dropUnset`) so the configured level applies.
 */
function applyThinking(settings: Settings, preset: ModelPreset, dropUnset: boolean): void {
	const thinking = lookup("defaultThinkingLevel");
	if (!thinking) return;
	if (preset.defaultThinkingLevel) thinking.override(settings, preset.defaultThinkingLevel as never);
	else if (dropUnset) thinking.clearOverride(settings);
}

/**
 * Session scope: bind the session to the preset by name. Roles come from
 * `modelPresets.<name>` live, so edited presets reach the session; nothing is
 * written to config.yml.
 */
function applySession(settings: Settings, preset: ModelPreset, name: string): void {
	dropRuntimeOverrides(settings);
	settings.setSessionModelPreset({ preset: name });
	applyThinking(settings, preset, true);
}

function clearSession(settings: Settings): void {
	settings.setSessionModelPreset(undefined);
	lookup("defaultThinkingLevel")?.clearOverride(settings);
}

/**
 * Global scope: bind the session and write `modelPreset` - the preset new
 * sessions start on - the same persistence `/modelpreset switch` performs.
 * Release a previous session preset first so its thinking override cannot
 * survive the new one.
 */
function applyGlobal(settings: Settings, preset: ModelPreset, name: string, releaseSession: boolean): void {
	if (releaseSession) clearSession(settings);
	dropRuntimeOverrides(settings);
	settings.setSessionModelPreset({ preset: name });
	cfgModelPreset.set(settings, name);
	applyThinking(settings, preset, false);
}

/**
 * Validate the `default` selector before writing, with role aliases (`@smol`)
 * expanded against the preset's own roles: presets also carry non-chat roles
 * (`web`, `judge`, ...), which do not resolve to chat models and which the
 * built-in switch does not validate either.
 */
function validateDefault(ctx: ExtensionContext, settings: Settings, preset: ModelPreset): string | undefined {
	const spec = preset.modelRoles.default;
	if (!spec) return undefined;
	const roleLookup = { getModelRole: (role: string) => preset.modelRoles[role] ?? undefined };
	if (resolveModelRoleValue(spec, ctx.models.list(), { settings, roleLookup }).model) return undefined;
	return `default role does not resolve: ${spec}`;
}

async function activateDefault(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	settings: Settings,
	preset: ModelPreset,
): Promise<string> {
	const spec = settings.getModelRole("default");
	if (!spec) return "no `default` role; active model unchanged";
	const resolved = resolveModelRoleValue(spec, ctx.models.list(), { settings });
	const model = resolved.model;
	if (!model) throw new Error(`default role \`${spec}\` does not resolve`);
	if (!(await pi.setModel(model))) throw new Error(`no API key for ${model.provider}/${model.id}`);
	const configured = lookup("defaultThinkingLevel")?.get(settings);
	const level = resolved.explicitThinkingLevel
		? resolved.thinkingLevel
		: (preset.defaultThinkingLevel ?? (typeof configured === "string" ? configured : undefined));
	if (level && level !== "inherit") pi.setThinkingLevel(level as ThinkingLevel);
	const shown = level && level !== "inherit" ? `, thinking ${level}` : "";
	const owner = settings.getModelRoleProvenance("default");
	const shadowed = spec !== preset.modelRoles.default ? ` (default role set by the ${owner} layer)` : "";
	return `${model.provider}/${model.id}${shown}${shadowed}`;
}

function latestMarker(ctx: ExtensionContext): SessionMarker | undefined {
	const entries = ctx.sessionManager.getBranch();
	for (let index = entries.length - 1; index >= 0; index--) {
		const entry = entries[index];
		if (entry.type !== "custom" || entry.customType !== SESSION_ENTRY) continue;
		const data = entry.data;
		if (typeof data !== "object" || data === null || Array.isArray(data)) continue;
		const name = (data as Record<string, unknown>).name;
		if (name === null || typeof name === "string") return { name };
	}
	return undefined;
}

function parseScope(value: string | undefined): Scope | undefined {
	return value === "session" || value === "global" ? value : undefined;
}

function parseArgs(raw: string): { name?: string; scope?: Scope; error?: string } {
	const words = raw.trim().split(/\s+/).filter(Boolean);
	const rest: string[] = [];
	let scope: Scope | undefined;
	for (let index = 0; index < words.length; index++) {
		const word = words[index];
		if (word === "--scope" || word.startsWith("--scope=")) {
			const value = word === "--scope" ? words[++index] : word.slice("--scope=".length);
			scope = parseScope(value);
			if (!scope) return { error: USAGE };
		} else {
			rest.push(word);
		}
	}
	if (rest.length > 1) return { error: USAGE };
	return { name: rest[0], scope };
}

async function askScope(ctx: ExtensionContext, name: string): Promise<Scope | undefined> {
	if (!ctx.hasUI) return undefined;
	const choice = await ctx.ui.select(`Apply preset "${name}" to`, [
		{
			label: "session",
			description: "runtime-only override for this session; not written to config.yml",
		},
		{
			label: "global",
			description: "also make it the preset new sessions start on (modelPreset in config.yml)",
		},
	]);
	return parseScope(choice);
}

function supported(settings: Settings | undefined): settings is Settings {
	return (
		typeof settings?.setSessionModelPreset === "function" && typeof settings?.clearModelRoleOverride === "function"
	);
}

export default function presetScope(pi: ExtensionAPI) {
	pi.setLabel("Session Presets");

	let holdsSessionOverrides = false;

	async function applyPreset(ctx: ExtensionContext, settings: Settings, scope: Scope | undefined, name: string) {
		const found = readPreset(settings, name);
		if (found.kind === "missing") return ctx.ui.notify(`Preset not found: ${name}`, "error");
		if (found.kind === "invalid") return ctx.ui.notify(`Preset "${name}" is malformed: ${found.reason}`, "error");

		const selected = scope ?? (await askScope(ctx, name));
		if (!selected) return ctx.ui.notify("Preset not applied: no scope selected", "warning");

		const reason = validateDefault(ctx, settings, found.preset);
		if (reason) return ctx.ui.notify(`Preset "${name}" not applied: ${reason}`, "error");

		if (selected === "session") {
			applySession(settings, found.preset, name);
			holdsSessionOverrides = true;
			pi.appendEntry(SESSION_ENTRY, { name });
		} else {
			applyGlobal(settings, found.preset, name, holdsSessionOverrides);
			holdsSessionOverrides = false;
			pi.appendEntry(SESSION_ENTRY, { name: null });
		}

		let activated: string;
		try {
			activated = await activateDefault(pi, ctx, settings, found.preset);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return ctx.ui.notify(
				`Preset "${name}" roles applied for ${selected}, but the model was not switched: ${message}`,
				"error",
			);
		}
		ctx.ui.notify(`Applied preset "${name}" for ${selected}: ${activated}`, "info");
	}

	function restore(ctx: ExtensionContext): void {
		if (ctx.agent.kind !== "main") return;
		const settings = pi.pi.settings;
		if (!supported(settings)) return;
		const marker = latestMarker(ctx);
		if (!marker || marker.name === null) {
			if (holdsSessionOverrides) clearSession(settings);
			holdsSessionOverrides = false;
			return;
		}
		const found = readPreset(settings, marker.name);
		if (found.kind !== "found") {
			if (holdsSessionOverrides) clearSession(settings);
			holdsSessionOverrides = false;
			ctx.ui.notify(`Session preset "${marker.name}" is no longer available`, "warning");
			return;
		}
		applySession(settings, found.preset, marker.name);
		holdsSessionOverrides = true;
	}

	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_switch", (_event, ctx) => restore(ctx));
	pi.on("session_branch", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));

	pi.registerCommand("preset", {
		description: "Apply a saved model preset to this session or globally (asks when no --scope)",
		getArgumentCompletions: prefix => {
			const settings = pi.pi.settings;
			const text = prefix.trimStart();
			// Only the first argument: preset names. Scope/action values are few
			// enough to type, and a wrong value gets a usage message.
			if (!supported(settings) || text.includes(" ")) return null;
			const items = getModelPresetNames(settings)
				.filter(name => name.startsWith(text))
				.map(name => ({ value: name, label: name, description: describePreset(settings, name) }));
			return items.length > 0 ? items : null;
		},
		handler: async (args, ctx) => {
			try {
				const parsed = parseArgs(args);
				if (parsed.error) return ctx.ui.notify(parsed.error, "warning");

				const settings = pi.pi.settings;
				if (!supported(settings)) {
					return ctx.ui.notify(`/preset requires oh-my-pi ${MIN_OMP} or newer`, "error");
				}
				const names = getModelPresetNames(settings);

				if (parsed.name === "list") {
					return ctx.ui.notify(
						names.length === 0 ? "No model presets saved." : `Model presets: ${names.join(", ")}`,
						"info",
					);
				}
				if (parsed.name === "current") {
					const marker = latestMarker(ctx);
					const sessionPreset = marker ? (marker.name ?? "none (cleared)") : "none";
					const role = settings.getModelRole("default") ?? "(unset)";
					return ctx.ui.notify(
						`Session preset: ${sessionPreset}; default role: ${role} (${settings.getModelRoleProvenance("default")})`,
						"info",
					);
				}
				if (names.length === 0) {
					return ctx.ui.notify("No model presets saved. Create one with /modelpreset save <name> first.", "warning");
				}

				if (!parsed.name) {
					if (!ctx.hasUI) return ctx.ui.notify(USAGE, "warning");
					const options = names.map(name => ({ label: name, description: describePreset(settings, name) }));
					const picked = await ctx.ui.select("Apply model preset", options);
					if (!picked) return ctx.ui.notify("Preset not applied", "info");
					return await applyPreset(ctx, settings, parsed.scope, picked);
				}
				if (!names.includes(parsed.name)) {
					return ctx.ui.notify(`Preset not found: ${parsed.name}. Available: ${names.join(", ")}`, "error");
				}
				await applyPreset(ctx, settings, parsed.scope, parsed.name);
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});
}
