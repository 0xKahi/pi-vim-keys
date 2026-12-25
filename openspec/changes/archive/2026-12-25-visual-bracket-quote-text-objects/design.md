# Design

## Context

See proposal.md for motivation. VimEngine registers the same visual sequences on two separate sequencers. The compass uses an inclusive cursor but exposes exclusive range ends to edits and highlighting. Surround already interprets b and q as specific output delimiters, not search families.

## Goals / Non-Goals

**Goals:** Resolve a pair before changing the anchor, and use one selection path across controls.

**Non-Goals:** Operator-pending commands, explicit delimiter bindings, syntax parsing, repeated expansion, visual-line text objects or changes to surround.

## Decisions

1. Register i and a with b/q suffixes on the characterwise sequencer only, using MultiCharKeySequence. Dispatch completions in handleVisualMode, consuming even misses. A normal-mode three-key sequence would delay v and exclude existing selections. Keep pending surround and character searches in control of their suffixes.
2. Use a pure resolver over logical buffer positions. Scan bracket tokens with a typed stack rather than a nearest-character search, retaining the deepest enclosing match or earliest eligible forward opener. Reject mismatched nesting rather than forming crossing pairs. For quotes, pair successive unescaped occurrences per delimiter on the current line. Treat families independently as plain text; do not infer language syntax. Choose the pair before trimming.
3. Return a half-open span or no result. Reuse grapheme-aware movement and compass anchoring as in mouse selection rather than adding a second highlight state. Anchor at the start and place the cursor on the last included unit, accounting for line breaks and atomic paste markers. Do not clear the old anchor on a miss.

## Risks / Trade-offs

- Literal delimiters in prose or strings can count as pairs. Document plain-text matching and test mixed delimiters.
- Bracket lookup can scan the entire buffer. Run only on completed commands; avoid an index that would need invalidation on every edit.
- Inclusive endpoints can accidentally include a closer. Verify exact yanked and deleted text for Unicode, wrapped rows and interiors ending at a line break.

## Migration Plan

No stored state or configuration changes. Removing the new registrations disables the feature without changing existing bindings.
