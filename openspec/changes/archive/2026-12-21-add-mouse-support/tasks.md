# Tasks

## 1. Configuration

- [x] 1.1 Add the default-on boolean to the main schema and loader. Test missing values, invalid types, explicit false and project precedence in the schema and loader suites.
- [x] 1.2 Extend the exported mini schema and resolved factory config. Test sparse layers, invalid overrides, factory precedence and continued exclusion of app settings in resolver and factory tests.
- [x] 1.3 Run `bun run buildSchema`, confirm the generated boolean default in assets/config.schema.json and check the README and docs/pi-mini-vim.md opt-out examples against both schemas.

## 2. Shared selection and gesture handling

- [x] 2.1 Add engine operations for cursor placement and fresh or extended ranges. Test every editing mode, reversed anchors, word boundaries, empty lines, pending chords and unchanged undo history.
- [x] 2.2 Implement per-control press, capture, drag, release and click-count handling. Test stationary release followed by click, successive counts, reverse drags, release outside bounds and cleanup without losing completed selections.
- [x] 2.3 Share multiline render geometry with hit testing. Compare positions against rendered text for wrapped and scrolled rows, optional borders, padding, wide glyphs and combining marks.

## 3. Main editor integration

- [x] 3.1 Route editable fullscreen gestures in VimModalEditor. Add and document visual `c` for keyboard and mouse ranges, testing character and line changes. Test focus, rerendering, selection persistence and keyboard extension, yank, delete and change after mouse selection.
- [x] 3.2 Verify disabled handling, autocomplete, transcript navigation and unrelated buttons retain prior routing with dispatch tests. Document the four gestures and drag-to-copy trade-off in README.md and check against those tests.

## 4. Embedded controls

- [x] 4.1 Connect mini controls to shared handling. Test forwarded events, capture results, mode callbacks, disposal and keyboard-only usage in a wrapper with bordered and borderless editors.
- [x] 4.2 Map input cells through horizontal scrolling and optional prefixes. Test prefix and placeholder hits, visible word selection and triple-click selection of the full hidden and visible value without newlines.
- [x] 4.3 Document local event forwarding and returning handler results in docs/pi-mini-vim.md. Verify the example against the public mini types and wrapper tests.

## 5. Integration checks

- [x] 5.1 Run `bun run type-check`, `bun run lint` and `bun run test`; confirm all suites pass.
- [x] 5.2 Smoke-test Pi fullscreen with all three controls: confirm drag selects without copying, double and triple clicks select the correct ranges, and disabling mouse restores prior behavior. Confirm regular mode retains terminal selection.
