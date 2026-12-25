# Proposal

## Why

Selecting a function argument list or a quoted value currently requires moving to both boundaries manually. Visual text objects let users select the right span without counting characters or knowing which delimiter surrounds it.

## What Changes

- Add characterwise visual commands `ib`, `ab`, `iq`, and `aq`, entered from normal mode as `vib`, `vab`, `viq`, and `vaq`.
- Select inside or including the innermost matching brackets or quotes. If outside, look for the next pair opening on the cursor line.
- Keep the result active for ordinary visual motions and edits. Preserve existing surround aliases and visual-line behavior.

## Capabilities

### New Capabilities

- `visual-text-objects`: Pair matching and characterwise selection in the main editor and mini controls.

### Modified Capabilities

## Impact

The shared Vim engine, visual key sequencing, selection tests and visual-mode documentation change. Mini controls already share the main command set. No new configuration, dependencies or host APIs are required.
