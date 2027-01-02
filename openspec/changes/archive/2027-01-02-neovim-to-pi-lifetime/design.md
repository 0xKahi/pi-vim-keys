# Design

## Context

Pi replaces extension instances on new, resume, fork and reload. In `src/index.ts` the pair captures the current editor, UI, config and Rex controller. Disposal closes the socket and loses the verified focus target. The invitation is consumed once, so rebuilding the pair cannot restore it. The existing v2 append ID orders requests within a connection but does not identify a draft.

## Goals / Non-Goals

**Goals:** Keep transport ownership independent of extension instances and make the draft boundary explicit even for bytes buffered across a switch.

**Non-Goals:** Reconnect after process exit, discover peers by directory, change Neovim's working directory, preserve unverified launches across switches, or move draft contents.

## Decisions

1. Keep a versioned, namespaced slot on the shared Pi process object, not in the extension factory or module cache. Store only the pair owner and its replaceable binding. Retain verified socket, partner block, focus action and request sequence. Use the existing private invitation and block validation, not a directory registry. A disconnected owner opens with the latest binding's cwd and pane preference.
2. Bind session callbacks for append and notifications on start. Detach by ownership token before disposing the Rex controller and editor. Reject while detached; never retain the old context in long-lived handlers. Check editor ownership and paste lock at delivery. Recreating an editor within one session changes the target but not the session identity.
3. On new/resume/fork/reload, cancel unverified attempts and retain verified pairs only. On quit, close and clear the slot idempotently. Peer loss clears focus and transport. Unref a detached socket so a missing replacement cannot keep Pi alive; reattach only to a compatible owner. Stale cleanup cannot clear a newer binding.
4. Use a coordinated protocol revision for draft identity. Pi advertises a connection-local generation on initial handshake and each rebind. Neovim stamps appends at confirmation with the last advertised generation; never retag pending messages. Reject stale generations or detached requests using normal recoverable rejection. A prompt confirmed during initial launch can use only that attempt's initial generation. Preserve ordered IDs and acknowledgement semantics. A Pi-only callback swap cannot distinguish delayed old frames from new input.

## Risks / Trade-offs

- Mixed companion versions → reject incompatible handshakes clearly rather than deliver untagged requests. Document updating both sides together.
- Confirmation before the new generation arrives → prefer recoverable rejection over guessing the intended draft.
- Reload retains old transport code → version the owner contract and release incompatible state; verify actual Pi reload alongside fresh-factory tests.

## Migration Plan

Ship matching Pi and Lua changes and fixtures together. Restart both editors once when upgrading from v2. To roll back, restore both previous versions and restart; no stored session or config migration is required.
