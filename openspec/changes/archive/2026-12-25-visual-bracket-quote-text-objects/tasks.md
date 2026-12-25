# Tasks

## 1. Resolve visual text objects

- [x] 1.1 Add a pure bracket resolver under src/editor and unit-test mixed nesting, multiline matches, cursor on either delimiter, malformed pairs and excluded angle brackets.
- [x] 1.2 Add line-local quote matching and test all three quote types, odd/even escape runs and unmatched quotes across lines.
- [x] 1.3 Share candidate priority and inside/around trimming; assert exact spans for enclosing versus forward matches, same-line opener limits, whitespace and empty pairs without fallback.

## 2. Integrate characterwise selection

- [x] 2.1 Register and dispatch ib, ab, iq and aq in src/engine/vim-engine.ts for characterwise visual mode only. Test pending prefixes, Escape, visual-line isolation, character searches and existing surround aliases in test/vim-engine.test.ts.
- [x] 2.2 Apply successful spans through the compass and cursor, preserving prior selections on misses. Test highlights and exact yank, delete and change results for new and existing selections, Unicode, atomic pastes, wrapped rows and multiline boundaries.
- [x] 2.3 Exercise the four normal-to-visual sequences through the main editor and both mini controls; assert identical selected text on shared single-line fixtures.
- [x] 2.4 Update docs/visual-mode.md and the README command overview. Check examples against the tests, distinguishing search families from surround aliases and explaining plain-text matching and fallback.

## 3. Integration checks

- [x] 3.1 Run bun test, bun run type-check and bun run lint; confirm no regressions across editor modes and controls.
