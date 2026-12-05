# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/getjump/omp-session-presets/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/getjump/omp-session-presets/releases/tag/v0.1.0
