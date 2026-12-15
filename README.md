# omp-session-presets

[![npm](https://img.shields.io/npm/v/omp-session-presets)](https://www.npmjs.com/package/omp-session-presets)
[![CI](https://github.com/getjump/omp-session-presets/actions/workflows/ci.yml/badge.svg)](https://github.com/getjump/omp-session-presets/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Oh My Pi](https://img.shields.io/badge/oh--my--pi-%E2%89%A5%2019.6.1-black)](https://github.com/can1357/oh-my-pi)

Session-scoped model presets for [Oh My Pi](https://github.com/can1357/oh-my-pi).

`/preset` applies the **same `modelPresets` you save with `/modelpreset`**, but first asks
where the preset should land: only this session, or also as the preset new sessions start
on. A session preset binds a preset by name, so its roles come from `modelPresets.<name>`
live, and switching presets in one terminal never changes the roles of another running
`omp`.

```text
/preset
  > Apply model preset
      deep    anthropic/claude-opus-5-5, xhigh, 4 roles, global
      fast    anthropic/claude-haiku-5-5:low, 2 roles, global
  > Apply preset "deep" to
      session   runtime-only override for this session; not written to config.yml
      global    also make it the preset new sessions start on (modelPreset in config.yml)

Applied preset "deep" for session: anthropic/claude-opus-5-5, thinking xhigh
```

## Why

`/modelpreset switch` binds the session to the preset by name and writes `modelPreset`,
the preset new sessions start on: with the default `global` storage that is the shared
`config.yml`, and every running `omp` process watches that file. `omp --preset <name>`
avoids the config write, but only at launch.

`/preset` gives you both, at any point in a session:

| Scope     | Writes                                        | New sessions         | Resumed session              |
| --------- | --------------------------------------------- | -------------------- | ---------------------------- |
| `session` | session binding only + a transcript marker    | unchanged            | marker re-applies the preset |
| `global`  | session binding + `modelPreset` in config.yml | start on that preset | the config default applies   |

Preset **definitions** stay where `/modelpreset save` puts them. There is no second store.

## Install

```sh
omp plugin install omp-session-presets
```

Then restart `omp`: extension modules load once per process, and `/reload-plugins` does
not replace code that is already loaded.

Straight from GitHub, pinned to a release:

```sh
omp plugin install 'github:getjump/omp-session-presets#v0.2.2'
```

From a local checkout:

```sh
git clone https://github.com/getjump/omp-session-presets
omp plugin link ./omp-session-presets
```

## Usage

```text
/preset                           pick a preset, then pick session or global
/preset <name>                    pick session or global
/preset <name> --scope session    no questions asked
/preset <name> --scope global
/preset list                      preset names
/preset current                   session preset and where the default role comes from
```

Preset names are completed as you type `/preset `. Each one is described by its
`default` selector, thinking level, role count and the config layer that owns it.

No presets yet? Set the roles you want with the model hub, then `/modelpreset save <name>`.

## How it works

**`session`** drops the `--model`/`--smol` runtime role overrides this process holds
(`Settings.clearModelRoleOverride()` per role), then binds the session with
`Settings.setSessionModelPreset({ preset: name })`: roles come from the preset definition
live, the preset's `null` roles unset, omitted roles fall back to `modelRoles`. The
preset's `defaultThinkingLevel` becomes a runtime override, or the previous session level
is dropped when the preset has none. A `preset-scope` entry in the transcript records the
choice.

**`global`** does the same binding and writes `cfgModelPreset`, the preset new sessions
start on - the persistence `/modelpreset switch` performs. A previous session preset this
process applied is released first.

**The active model** is switched right away to the effective `default` role, resolved
the way `/modelpreset switch` resolves it, role aliases such as `@smol` included. A
`--config` overlay or project config can still decide `default`; the message then names
that layer. The thinking level is the selector's own `:level` if it has one, else the
preset's `defaultThinkingLevel`, else your configured one; `:inherit` keeps what the
model switch applied.

**Session events.** On `session_start`, `session_switch`, `session_branch` and
`session_tree` the extension reads the latest marker on the current branch:

- a session preset is re-bound and the preset's thinking level applied (the session's
  saved active model is kept);
- in a session without one, or whose preset was deleted since, a binding this process
  applied for another session is released, so `/new` starts from your configured roles;
- runtime roles set at launch (`omp --preset`, `--model`) are dropped by the next
  `/preset` application.

**Failures write nothing.** A missing or malformed preset, or a `default` role that does
not resolve to an available model (aliases expanded against the preset's own roles), is
reported and nothing changes. If the preset is applied but the model cannot be switched
(no API key), the message says so.

Validation is OMP's own (`getModelPreset`), so `/preset` accepts and rejects the same
presets as `/modelpreset`. Non-chat roles (`web`, `judge`, custom roles) are applied
verbatim and not validated, also like `/modelpreset`.

## Compatibility

Requires Oh My Pi **19.6.1 or newer**, the first release with the session-preset API
(`Settings.setSessionModelPreset()`, `Settings.clearModelRoleOverride()`,
`cfgModelPreset`). On 19.6.0 and older the module cannot load those symbols; `/preset`
does not run. Unit tests run on 19.6.1.

The extension imports a few OMP modules directly (`config/model-presets`,
`config/model-resolver`, `config/model-settings`, `config/registry`). They are not a
stable public API, so CI also runs the unit tests against the latest OMP every week.

It is plain TypeScript loaded by OMP's Bun runtime: no build step, no runtime
dependencies.

## Limitations

- Models are resolved among all models with credentials. Unlike `/modelpreset switch`,
  a `--models` scope and the `enabledModels` allowlist are not applied: extensions cannot
  see them.
- A preset without a `default` role leaves the active model as it is, where
  `/modelpreset switch` would pick the first available model.
- Presets named `list` or `current` can be applied only from the picker.
- `/preset current` reports the `default` role only; use the model hub for the rest.
- Checked in the TUI and RPC modes. ACP (editor integrations) is untested: there each
  session has its own copy of the settings, which an extension cannot reach.
- After updating the plugin, restart `omp`.

## Troubleshooting

- **`bun run test` fails with `SQLiteError: no such table: main.cache`** on Bun 1.3.12:
  upgrade to Bun 1.4.5, the version pinned in `packageManager` in `package.json`.

## Development

Local checks need Bun 1.4.5, the version pinned in `packageManager` in `package.json`.
Check yours with `bun --version`. On older Bun (for example 1.3.12) `bun run test` fails
with `SQLiteError: no such table: main.cache`. An `omp` binary already contains a Bun:
prefix a command with `BUN_BE_BUN=1 omp` instead of `bun`.

```sh
bun install
bun run check              # biome, tsc against the pinned OMP types, unit tests
bun run format             # apply formatting and safe lint fixes
bun run test:integration   # RPC smoke test against your local omp
```

Unit tests (`test/unit`) drive the extension with OMP's real `Settings`, backed by a
temporary `config.yml`, and the bundled model catalog. They need no API keys and no
`omp` install.

The integration test (`test/integration`) starts `omp --mode rpc --no-extensions` with only
this checkout's extension (an installed copy of the plugin stays out) and
a temporary preset overlay built from your configured `modelRoles`, applies it with
`--scope session` and checks that `/preset current` reports `(runtime)` provenance. It is
skipped when `omp` or a configured `modelRoles.default` is missing, and never writes to
your config.

To try a change by hand: `omp plugin link .`, restart `omp`, run `/preset`.

## License

[MIT](LICENSE)
