# omp-session-presets

[![npm](https://img.shields.io/npm/v/omp-session-presets)](https://www.npmjs.com/package/omp-session-presets)
[![CI](https://github.com/getjump/omp-session-presets/actions/workflows/ci.yml/badge.svg)](https://github.com/getjump/omp-session-presets/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Oh My Pi](https://img.shields.io/badge/oh--my--pi-%E2%89%A5%2019.3.0-black)](https://github.com/can1357/oh-my-pi)

Session-scoped model presets for [Oh My Pi](https://github.com/can1357/oh-my-pi).

`/preset` applies the **same `modelPresets` you save with `/modelpreset`**, but first asks
where the roles should land: only this session, or persistently in your config. A
session preset is a runtime override, so switching presets in one terminal never changes
the roles of another running `omp`.

```text
/preset
  > Apply model preset
      deep    anthropic/claude-opus-5-5, xhigh, 4 roles, global
      fast    anthropic/claude-haiku-5-5:low, 2 roles, global
  > Apply preset "deep" to
      session   runtime-only override for this session; not written to config.yml
      global    persist modelRoles in the configured storage layer (config.yml)

Applied preset "deep" for session: anthropic/claude-opus-5-5, thinking xhigh
```

## Why

`/modelpreset switch` writes the preset's roles to the layer selected by
`modelRoleStorage`. With the default `global` storage that is the shared `config.yml`,
and every running `omp` process watches that file: a switch in one terminal changes the
roles of all of them. `omp --preset <name>` avoids that, but only at launch.

`/preset` gives you both, at any point in a session:

| Scope     | Writes                                                            | Other `omp` processes | Resumed session              |
| --------- | ----------------------------------------------------------------- | --------------------- | ---------------------------- |
| `session` | runtime override only (the `--preset` path) + a transcript marker | unaffected            | marker re-applies the preset |
| `global`  | the `modelRoleStorage` layer, like `/modelpreset switch`          | see the change        | persisted roles apply        |

Preset **definitions** stay where `/modelpreset save` puts them. There is no second store.

## Install

```sh
omp plugin install omp-session-presets
```

Then restart `omp`: extension modules load once per process, and `/reload-plugins` does
not replace code that is already loaded.

Straight from GitHub, pinned to a release:

```sh
omp plugin install 'github:getjump/omp-session-presets#v0.1.0'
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

**`session`** replaces the runtime `modelRoles` record whole with
`Settings.overrideModelRolesWhole()`, the call `omp --preset` makes at launch: the
preset's roles plus `null` tombstones for every role it leaves out, so roles from your
config or an earlier preset do not leak in. A preset owned by a project config is applied
as untrusted, exactly like `--preset`, so it never widens your model grants. The preset's
`defaultThinkingLevel` becomes a runtime override too, or the previous session level is
dropped when the preset has none. A `preset-scope` entry in the transcript records the
choice.

**`global`** drops the session overrides this process applied, if any, then calls
`Settings.replaceModelRoles()`, the persistence path of `/modelpreset switch`, and stores
`defaultThinkingLevel`. The transcript records that the session preset was cleared.

**The active model** is switched right away to the effective `default` role, resolved
the way `/modelpreset switch` resolves it, role aliases such as `@smol` included. With
`global`, a `--config` overlay or project config can still decide `default`; the message
then names that layer. The thinking level is the selector's own `:level` if it has one,
else the preset's `defaultThinkingLevel`, else your configured one; `:inherit` keeps what
the model switch applied.

**Session events.** On `session_start`, `session_switch`, `session_branch` and
`session_tree` the extension reads the latest marker on the current branch:

- a session preset is re-applied (roles and thinking level; the session's saved active
  model is kept);
- in a session without one, or whose preset was deleted since, overrides this process
  applied for another session are released, so `/new` starts from your configured roles;
- runtime roles set at launch (`omp --preset`, `--model`) are left alone until you apply
  a session preset. That preset replaces them for the rest of the process, so releasing
  it later falls back to your configured roles, not to the launch ones.

**Failures write nothing.** A missing or malformed preset, or a `default` role that does
not resolve to an available model (aliases expanded against the preset's own roles), is
reported and nothing changes. If the roles are
applied but the model cannot be switched (no API key), the message says so.

Validation is OMP's own (`getModelPreset`), so `/preset` accepts and rejects the same
presets as `/modelpreset`. Non-chat roles (`web`, `judge`, custom roles) are applied
verbatim and not validated, also like `/modelpreset`.

## Compatibility

Requires Oh My Pi **19.3.0 or newer**, the first release with
`Settings.overrideModelRolesWhole()`. On older versions `/preset` says so instead of
running. Unit tests pass on 19.3.0, 19.4.4 and 19.4.5; the RPC smoke test runs against
19.4.4.

The extension imports a few OMP modules directly (`config/model-presets`,
`config/model-resolver`, `config/registry`). They are not a stable public API, so CI also
runs the unit tests against the latest OMP every week.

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

## Development

You need Bun 1.4.4 or newer, the version OMP itself requires. An `omp` binary already
contains one: prefix a command with `BUN_BE_BUN=1 omp` instead of `bun`.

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
