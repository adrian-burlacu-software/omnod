---
title: "Omnod alpha: phone UX system"
template: ux-system
label: "System UX Design"
version: 1.0.0
status: final
created: "2026-12-11"
updated: "2026-12-11"
sources:
  - ../initiative-alpha.md
  - ../prd-omnod-alpha/prd-omnod-alpha.md
  - ../tickets/epic-ask-and-watch/epic-ask-and-watch.md
  - ../../../README.md
  - "omalauncher screenshots and README (github.com/SimonSchubert/omalauncher)"
companions: [DESIGN.md, EXPERIENCE.md]
---

# Omnod alpha: phone UX system

## Table of Contents

- [Design brief and foundation](#design-brief-and-foundation)
- [Visual identity and tokens](#visual-identity-and-tokens)
- [Information architecture](#information-architecture)
- [Component and state patterns](#component-and-state-patterns)
- [Interaction and accessibility](#interaction-and-accessibility)
- [Key system flows](#key-system-flows)
- [Artifacts and handoffs](#artifacts-and-handoffs)
- [Open questions](#open-questions)

## Design brief and foundation

The shared phone UX for Omnod's alpha, used by Ask and watch (E01), Nod (E02) and Read the code (E03). The look lives in [DESIGN.md](DESIGN.md); layout and behaviour live in [EXPERIENCE.md](EXPERIENCE.md); on any conflict with a mockup, those two files win.

- **Form factor:** a web page in the phone's browser (Chrome or Brave) on a Galaxy A55, held in one hand, thumb-driven, with Android's keyboard and dictation. Portrait first.
- **Design system:** new and small, no component library inherited. Colours come from the user's active Omarchy theme, read from `~/.config/omarchy/current/theme/colors.toml` (today `tokyo-night`), with a built-in fallback on Linux machines without Omarchy (INV-9).
- **Live theme (the user's rule):** Omnod's server reads the active Omarchy theme while it runs and maps its colour roles (background, foreground, accent, muted, red, green, yellow and the rest) to the interface's colour values; when the user switches theme, the open page follows without a reload.
- **Feel:** omalauncher's framed tiles, monospace type and single "agent ⌄ ask…" bar with a mic; VS Code's pane layout, not its scope.
- **Accessibility:** WCAG 2.2 AA with proper ARIA roles and labels, chosen by the user.
- **Order of work:** structure first (how the five panes fit), looks after.
- **Fixed inputs:** one file at full width; the diff always visible and updating live; a small agent icon that moves while working and stops when waiting; no notifications.
- **Sources:** [initiative](../initiative-alpha.md), [PRD](../prd-omnod-alpha/prd-omnod-alpha.md) (panes table, UJ-1, UJ-2, OQ-4), [Ask and watch](../tickets/epic-ask-and-watch/epic-ask-and-watch.md), [README](../../../README.md), omalauncher's screenshots.

## Visual identity and tokens

Dark, flat, thin framed tiles with small corners, in the user's live Omarchy colours; Android's own fonts, sans-serif for reading and monospace for the nerdy bits and code; colours lifted automatically to pass WCAG AA. Tokens and rules: [DESIGN.md](DESIGN.md).

## Information architecture

Chat is home, with live change cards in the stream; files slide in from the left, changes from the right, a file opens full width over chat, the agent icon opens a quick view, and ☰ jumps anywhere. Full rules: [EXPERIENCE.md, Information architecture](EXPERIENCE.md#information-architecture).

| Pane (PRD) | Lives in |
|---|---|
| Chat | Home screen |
| Git changes | Right sheet; change cards in chat lead there |
| Project structure | Left sheet |
| Code files in tabs | Full-width file view over chat |
| Agents quickview | Pop-over from the agent icon |

## Component and state patterns

Thirteen shared components (header, pixel-creature agent icon, prompt bar, messages, tool steps, permission/question card, auto-allowed line, error card, change card, sheet, menu, diff, connection bar) in [DESIGN.md, Components](DESIGN.md#components); behaviour in [EXPERIENCE.md, Component patterns](EXPERIENCE.md#component-patterns) and every agent, project and connection state in [EXPERIENCE.md, State patterns](EXPERIENCE.md#state-patterns).

## Interaction and accessibility

Tap, edge swipes and ☰; Android back closes the top layer first; the mic uses the browser's speech recognition and falls back to the keyboard's mic; Reject acts at once with Undo; no notifications, vibration or sounds. WCAG 2.2 AA with full ARIA, runtime contrast checks, reduced motion and screen-reader announcements. See [Interaction rules](EXPERIENCE.md#interaction-rules), [Tone of voice](EXPERIENCE.md#tone-of-voice) and [Accessibility floor](EXPERIENCE.md#accessibility-floor).

## Key system flows

Three flows with failure paths in [EXPERIENCE.md, Key flows](EXPERIENCE.md#key-flows): Ask, watch, nod (UJ-1); Read and fix (UJ-2), where a hand edit also shows as a change card in the stream; and Pick up where you left off.

## Artifacts and handoffs

- **Wireframe:** [wireframes/panes.html](wireframes/panes.html), interactive; option E is the chosen layout, A to D the alternatives.
- **Contracts:** [DESIGN.md](DESIGN.md) and [EXPERIENCE.md](EXPERIENCE.md); story 1 of Ask and watch cites them in its references and context.
- **No external design tools** were used.

## Open questions

- **The agent notices hand edits (the user's idea).** When the user edits by hand, Omnod could tell the agent, so it knows about the edit and can say it is waiting for the user. It changes what Omnod sends the agent, so it is a product call: owner the user with the product manager; revisit when Read the code (E03) is refined.
- **Brave and speech recognition.** If the user's browser is Brave, check at story 2 whether its speech recognition works; otherwise the keyboard-mic fallback applies.

