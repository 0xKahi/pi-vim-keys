# Design

## Context

See proposal.md and specs/neovim-prompt-stack/spec.md. The main extension already emits configured event targets verbatim, recreates editors inside a session. Rex clipboard mode has its own pending-input lock. Ordinary unsolicited bracketed paste in normal mode is discarded; it is not a delivery mechanism.

## Goals / Non-Goals

**Goals:** Make pairing symmetric, use the live draft as the only review surface and pay for context expansion only on confirmation.

**Non-Goals:** No project registry, cross-host communication, generic pane providers, new keymap defaults, separate prompt storage, border count, manual paste action, prompt presets, source snapshots or remote execution API.

## Decisions

### The launcher listens; the session owns the connection

Both runtimes can open a private Unix socket with existing APIs (Node net and Neovim vim.uv). Whichever initiates creates a random short socket path under a user-only temporary directory (0700), binds before launching and accepts one compatible partner. This avoids a permanent Pi server and a discovery race when Neovim starts first.

Use Rex split targeting the initiator's REX_BLOCK, passing cwd explicitly, Pi on the right or Neovim on the left. Pass the ephemeral socket path via a child-only environment variable, not prompt text or credentials. Capture the returned pane ID; exchange pane IDs in the handshake so either side can focus its peer. Consume and unset the invitation immediately. Require a live connection before reuse. Coalesce concurrent opens and never retry a timed-out split blindly.

Use a bounded startup timeout. Close the listener and unlink its path after pairing or failure. Dispose streams and owned temporary resources on disconnect, shutdown or session switch. Never kill a user pane. No recurring timer, directory scan or automatic reconnect.

### Small, directional protocol

Use UTF-8 newline-delimited JSON. Bump the hello version to 2 on both sides: version 1 accepts notes into a stack, so a successful version 1 response would not guarantee insertion. Accept only the opposite role and the expected Rex block. Neovim sends an `append` request with an ID and resolved text. Pi replies with `accepted` and the matching ID only after the edit succeeds, or `rejected` with that ID and a reason. No count, separate paste command, submit or shell operation is addressable.

Buffer partial frames, split combined reads and bound each encoded frame to 256 KiB. Reject invalid or oversized input without truncation. No aggregate stack budget is needed. Permit one outstanding request. A confirmation during startup waits in Neovim only for that handshake; start the acknowledgement timeout when writing the request. Distinguish an unsent launch failure from uncertain delivery after writing. In either case restore original text before any prefill on reopening. For uncertainty tell the user to check the draft before retrying. Never replay automatically.

### Companion loading and references

Expose `open()` and `input(initial?)` from lua/pi-vim-keys/init.lua. Invited processes require the module at startup; defer Snacks and context modules until needed. Pi registers only `nvim.open` once in src/index.ts and routes it to the live session. Neither side starts a socket on an ordinary unpaired startup.

Unlike explicit open, input reuses an existing or starting pair without focusing Pi. When unpaired use Rex split with `--focus=false` and show Snacks immediately above the cursor. Schedule UI work on Neovim's main loop. Use the same token vocabulary and boundaries for completion, highlighting and expansion. Label the prompt as adding to Pi's draft, not stacking or submitting.

Remember the originating buffer, cursor and normalized visual line span before Snacks takes focus. Resolve only referenced tokens once, on confirmation, without recursively expanding generated text. Use paths relative to the pair's initial cwd when inside it, absolute otherwise; use path:line or path:start-end. Order listed file paths by buffer number, diagnostics by position. Render empty lists explicitly as "(no files)" or "(no diagnostics)". Keep unknown tokens and embedded email fragments literal. Missing Snacks or stale source context produces a recoverable error. File references describe disk locations, not unsaved changes.

### Pi editor boundary

Resolve the live session's current main editor at request time, not at pairing time. Reject stale sessions, absent editors and pending Rex clipboard pastes without mutation. An active response does not itself lock the editable draft. Never call submit, steering or follow-up APIs.

Use one paste-aware transaction per prompt rather than simulated keystrokes, clipboard operations or replacing expanded draft text. Append at the end, adding a newline only when the nonempty draft does not already end in one and the prompt does not begin with one. Preserve all user text, including internal line breaks. Snapshot the cursor and paste metadata, preserve mode and selection, and restore the editing position before committing history. On failure leave text and history unchanged. Refresh the editor normally, without a border overlay.

The draft replaces the session FIFO: no count notifications, deferred paste binding or separate lifetime for delivered text. Individual edits let users undo the latest note without losing the previous one.

### One repository

Use the repository root as the Neovim runtime path; keep package.json's npm whitelist intact. Add this exact root stylua.toml during implementation:

```toml
column_width = 120
line_endings = "Unix"
indent_type = "Spaces"
indent_width = 2
quote_style = "AutoPreferSingle"
collapse_simple_statement = "Never"
call_parentheses = "Always"
```

## Risks / Trade-offs

- Protocol skew between npm and Git installations -> reject mismatches with an upgrade hint.
- Paths can drift after edits -> document save-before-review and include the captured line range.
- Large or hostile diagnostic text -> bound messages, treat content as data, and prevent terminal control sequences from triggering actions.
- Socket path length and stale launches -> use short paths, report setup errors, and clean up on every normal exit path.
- Unsolicited edits during typing → preserve editing state, isolate each undo step and reject locked editors rather than delaying writes.

## Migration Plan

Release both runtimes together. Users of the development version should paste any old pending notes before upgrading, remove the `nvim.paste` binding and restart both peers. Keep the optional `nvim.open` binding. Document both launch directions and manual checks in docs/neovim.md. Roll back both peers together; no saved data or config schema migration is required.
