# Spec Delta

## MODIFIED Requirements

### Requirement: Lightweight lifecycle
The integration SHALL operate without polling, background discovery or a persistent daemon. A verified pair SHALL belong to the running Pi process, not a session or directory. Delivery SHALL target only the active session’s current main editor.

#### Scenario: Ordinary startup
- **WHEN** neither side initiates pairing or receives a pairing invitation
- **THEN** no integration listener, recurring timer or companion process starts

#### Scenario: Editor replacement
- **WHEN** Pi recreates its editor within the paired session and a prompt arrives
- **THEN** only the replacement editor receives the prompt

#### Scenario: Partner closes
- **WHEN** Neovim disconnects after successful delivery
- **THEN** the draft remains editable in Pi and the next explicit open can create a new pair using the active session’s directory and pane settings

#### Scenario: Session ends
- **WHEN** the Pi session ends during delivery
- **THEN** no outstanding request transfers to the next session, even if it arrives after the replacement editor is ready; rejected text remains recoverable without automatic replay

#### Scenario: Switch sessions or reload
- **WHEN** either side initiated the verified pair and the same Pi process starts a new session, resumes, forks or reloads the extension
- **THEN** either open action focuses the original partner without another launch and a newly confirmed note reaches only the replacement draft

#### Scenario: Resume in another project
- **WHEN** Pi resumes in a directory where another Pi process already has its own pair
- **THEN** each process retains its original Neovim partner and neither can append to the other’s draft through its pair

#### Scenario: No active editor during handoff
- **WHEN** a note is confirmed after the old session detaches but before the replacement is ready
- **THEN** delivery fails without editing either draft, Neovim retains the text for manual recovery and the verified pair remains connected

#### Scenario: Pi quits
- **WHEN** Pi quits during pairing or with a live peer
- **THEN** Pi releases pairing resources and Neovim no longer treats that Pi as connected
