# Design

## Context

Pi TUI 1.10 routes fullscreen events to components. Its Editor handles autocomplete and synthesized clicks but leaves drags to screen selection. VimModalEditor and the mini controls share a Vim engine, not a common rendered layout. See proposal.md for the compatibility change.

## Goals / Non-Goals

**Goals:** Keep one selection state for keyboard and mouse, map visible cells to logical positions, and preserve native routing outside editable text.

**Non-Goals:** Terminal mouse tracking, transcript navigation changes, wheel bindings, drag autoscroll, or new clipboard behavior outside the editor.

## Decisions

1. **Use Pi gesture dispatch, not timers or raw escape sequences.** Give each control its own shared-controller instance. On an eligible left press save the buffer position and request capture and focus; do not reset an existing anchor yet. On first drag create a new range from the saved press, then update its active end. Release clears transient capture state, not the selection. Pi sends a separate click after a stationary release; use its coordinates and clickCount (default one). Handle successive counts immediately with no delayed single-click action. Ignore Vim routing in transcript mode. Delegate disabled and unrelated interactions to existing handlers, including autocomplete.
2. **Project from the last render, not a fixed row offset.** Reuse the multiline highlight renderer's wrapping, hidden-row count, padding and actual border visibility. For the input retain the visible slice start and rendered prefix width. Map terminal columns to grapheme boundaries, including wide glyphs; clamp trailing space to a valid mode-specific position. Exclude decorations and placeholder glyphs as selectable text. Clamp captured drags to visible edges and discard stale presses on disposal or buffer replacement. Simulating base clicks would assume borders and mutate the cursor before the gesture is known.
3. **Use engine transitions rather than emulated keys.** Expose position and range operations through the same anchor, cursor, mode callbacks and highlight path as keyboard selection. Clear incompatible pending chords. Preserve the anchor only on single clicks. Match the movement controller's Unicode letter, number and underscore runs for words; assume a non-word hit selects one grapheme, with empty rows staying valid. Anchor word selection at its start and finish at the final grapheme. Keep line selections logical. For visual `c`, save the original selection to the register and remove its character span, leaving a replacement row for line-wise changes. Enter insert mode at the start. Request a render after changes; no buffer mutation or undo entry for selection alone.
4. **Resolve configuration once per existing configuration lifecycle.** Default the final boolean to true, not each partial layer. Preserve explicit false through main and mini resolution, with mini factory overrides last. Extend the mini allowlist and exported schema instead of importing app settings. Document forwarding local events and returning the dispatch result so embedding layers preserve capture.

## Risks / Trade-offs

- Native drag-to-copy is displaced inside text → document the opt-out prominently and exercise disabled dispatch.
- Layout drift after wrapping, scrolling or prefix changes → test hit positions against rendered cells, including combining and wide characters.
- A host may omit events or swallow capture → keep keyboard paths independent and test a forwarding wrapper with Pi's press/release/click ordering.

## Migration Plan

Ship the schema, controls and documentation together. Existing configurations need no edits. Set `mouse` to false to restore previous routing; remove the key before rolling back to a version that does not recognize it.
