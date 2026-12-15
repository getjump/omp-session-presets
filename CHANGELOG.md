# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- `engines.bun` now requires `>=1.4.5` (was `>=1.4.4`), matching `packageManager: bun@1.4.5`;
  local tests fail on older bun (for example 1.3.12: `SQLiteError: no such table: main.cache`).

## [0.2.2] - 2026-12-14

### Changed

- Re-release of 0.2.1 without code changes: it publishes through the tag workflow so
  npm can validate the package's trusted-publishing configuration.

## [0.2.1] - 2026-12-14

### Fixed

- The minimum version is **19.6.1**, not 19.6.0: the session-preset API
  (`Settings.setSessionModelPreset()`, `Settings.clearModelRoleOverride()`,
  `cfgModelPreset`) first shipped in 19.6.1, while 19.6.0 still has the removed
  `overrideModelRolesWhole()`/`replaceModelRoles()`. On 19.6.0 the module cannot
  link `cfgModelPreset`; on 19.6.1 and newer it loads and the gate reports 19.6.1.

## [0.2.0] - 2026-12-14

### Changed

- Migrated to the omp 19.6 session-preset API, the release that replaced
  `overrideModelRolesWhole()`/`replaceModelRoles()` with `setSessionModelPreset()` and
  `clearModelRoleOverride()` and made presets session-bound by name. `/preset` now
  requires Oh My Pi 19.6.1 or newer; on older versions it says so instead of running.
- `session` scope binds the session to the preset by name instead of replacing the
  runtime `modelRoles` record; the preset's roles apply live and omitted roles fall back
  to `modelRoles`.
- `global` scope writes `modelPreset` (the preset new sessions start on) instead of the
  preset's roles into `modelRoles`, matching `/modelpreset switch` in 19.6.

## [0.1.0] - 2026-12-05

### Added

- `/preset` applies a saved `modelPresets` entry to the current session (runtime
  override, the `omp --preset` path, plus a transcript marker) or globally
  (`replaceModelRoles`, the `/modelpreset switch` path). Without `--scope` it asks.
- Interactive picker; each preset is described by its `default` selector, thinking level,
  role count and owning layer. Preset names are completed in the composer.
- `/preset list` and `/preset current` (session preset and `default` role provenance).
- Session presets are re-applied on `session_start`, `session_switch`, `session_branch`
  and `session_tree`, and released when switching to a session without one. Runtime roles
  set at launch (`--preset`, `--model`) are left alone.
- The live model switches to the effective `default` role (role aliases expanded,
  a higher layer that still decides `default` is named) with the same thinking-level
  rules as `/modelpreset switch`. A missing API key is reported instead of claiming
  success.
- Clear error on OMP versions older than 19.3.0.

[Unreleased]: https://github.com/getjump/omp-session-presets/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/getjump/omp-session-presets/releases/tag/v0.2.2
[0.2.1]: https://github.com/getjump/omp-session-presets/releases/tag/v0.2.1
[0.2.0]: https://github.com/getjump/omp-session-presets/releases/tag/v0.2.0
[0.1.0]: https://github.com/getjump/omp-session-presets/releases/tag/v0.1.0
