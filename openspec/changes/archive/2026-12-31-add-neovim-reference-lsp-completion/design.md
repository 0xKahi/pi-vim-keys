# Design

## Context

The Neovim 0.11+ companion captures a source before opening Snacks. In input.lua, on_buf installs completefunc and TextChangedI/CompleteDone callbacks. Snacks reapplies buffer options on resize. context.lua already owns byte-based matching, highlighting and location-only resolution. The pending neovim-prompt-stack spec requires standalone suggestions but does not prescribe a frontend.

## Goals / Non-Goals

**Goals:** Keep one owner of Pi suggestions, isolate prompt lifetimes and reuse the resolver without doing diagnostic work per keystroke.

**Non-Goals:** No global completion settings, generic frontend discovery, new reference syntax, external server or changes to pair.send.

## Decisions

1. **Select per prompt.** Keep native setup as an idempotent fallback. At prompt activation in the correct buffer (including InsertEnter for lazy loading), check that blink.cmp is loaded, enabled for this prompt and offers its LSP source. Use guarded frontend capability checks, not mere installation or a forced require. Respect explicit disablement. If eligibility cannot be established, stay native. Supporting arbitrary completion engines via installation heuristics would risk silently losing suggestions.
2. **Attach one in-process client.** Use a Lua RPC transport with vim.lsp.start scoped to the Snacks buffer, no client reuse, completion trigger `@`, and resolve support. Handle initialization, cancellation, shutdown and exit locally. Guard native callbacks and completefunc by ownership, including options reapplied on resize. Hand over only once ready; on failed start, initialization timeout or unexpected detach, stop the client and retain or restore native behavior. Invalidate callbacks and stop resources on confirm, cancel, toggle or buffer destruction. Ignore late replies. This avoids shared source state and a custom blink source.
3. **Use exact edits.** Translate the request position from negotiated LSP units into a byte column on the prompt line. Use context.completions, converting its one-based start back to LSP units for a plain-text edit from the leading @ through the cursor. Return no Pi items for invalid positions or stale buffers. Explicit edits avoid relying on frontend word boundaries. Leave frontend navigation to its mappings; ensure a visible Pi menu consumes acceptance before Snacks can confirm.
4. **Resolve lazily.** Associate items with the originating prompt and known token. On resolve, use context.resolve on that token alone with the captured source. Return plaintext documentation or the unchanged item on failure. Never pass arbitrary item text to the resolver. Do not cache previews for confirmation or change recovery state. Eager documentation would scan buffers and diagnostics even for ignored suggestions.

## Risks / Trade-offs

- [Prompt buffers may be excluded by frontend configuration] → Document eligibility and test enabled and disabled blink configurations; do not override user settings.
- [Frontend mappings and Snacks can compete for Enter] → Verify actual acceptance, cancellation and separate confirmation with real Snacks and blink, not just RPC fixtures.
- [Delayed initialization after close] → Bound startup and check prompt identity before every ownership transition.

## Migration Plan

Ship with the companion only. Existing native-only installs require no action. Reverting the Lua integration restores the native path without touching stored data or paired Pi versions.
