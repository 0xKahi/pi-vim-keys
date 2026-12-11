# Spec Delta

## ADDED Requirements

### Requirement: Pending Rex paste subprocess cancellation

When a pending Rex paste ends by `esc` cancellation, timeout, toggle-off, or controller disposal, the extension SHALL abort any in-flight Rex CLI subprocess for that request and SHALL NOT launch `pane.paste` if an in-flight block-owner lookup settles after cancellation.

#### Scenario: Cancelled while owner lookup is in flight

- **WHEN** a Rex paste is requested, the user cancels with `esc` (or the controller is disposed) before block-owner lookup resolves, and the owner lookup subsequently settles
- **THEN** the owner lookup signal is aborted and `rex do pane.paste` is never launched

#### Scenario: Timeout aborts in-flight Rex paste subprocess

- **WHEN** a Rex paste is pending and the timeout elapses while the Rex CLI subprocess is still running
- **THEN** the subprocess is aborted via its signal, no Rex paste remains pending, and the timeout notification is shown
