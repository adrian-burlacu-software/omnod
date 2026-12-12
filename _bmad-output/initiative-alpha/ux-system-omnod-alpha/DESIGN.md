---
name: Omnod
status: final
updated: "2026-12-11"
description: Touch-first cockpit for coding agents on a phone. Dark, flat, framed tiles in the user's live Omarchy colours.
colors:
  # Values shown are the tokyo-night theme and the built-in fallback.
  # At runtime each token takes the named role from ~/.config/omarchy/current/theme/colors.toml.
  surface-base: '#1a1b26'        # role: background
  surface-sunken: '#13141c'      # role: dark_background
  surface-raised: '#24283b'      # role: lighter_background
  ink-primary: '#a9b1d6'         # role: foreground
  ink-strong: '#c0caf5'          # role: bright_foreground
  ink-secondary: '#565f89'       # role: dark_foreground (contrast-adjusted, see Colors)
  border-frame: '#414868'        # role: muted
  accent: '#7aa2f7'              # role: accent
  status-add: '#9ece6a'          # role: green
  status-remove: '#f7768e'       # role: red
  status-waiting: '#e0af68'      # role: yellow
typography:
  body:
    fontFamily: 'system-ui, Roboto, sans-serif'
    fontSize: 16px
    lineHeight: 1.45
  label:
    fontFamily: 'ui-monospace, "Droid Sans Mono", monospace'
    fontSize: 13px
    lineHeight: 1.3
  code:
    fontFamily: 'ui-monospace, "Droid Sans Mono", monospace'
    fontSize: 14px
    lineHeight: 1.5
rounded:
  sm: 2px
  md: 4px
spacing:
  '1': 4px
  '2': 8px
  '3': 12px
  '4': 16px
  touch: 44px
components:
  header:
    background: '{colors.surface-base}'
    border: '{colors.border-frame}'
    text: '{typography.label}'
    height: '{spacing.touch}'
  agent-icon:
    color: '{colors.accent}'
    waiting-color: '{colors.ink-strong}'
    size: 24px
  prompt-bar:
    background: '{colors.surface-base}'
    field-border: '{colors.border-frame}'
    send-icon: '{colors.accent}'
    min-height: '{spacing.touch}'
  message-user:
    border: '{colors.accent}'
    text: '{colors.ink-strong}'
    rounded: '{rounded.md}'
  message-agent:
    border: '{colors.border-frame}'
    text: '{colors.ink-primary}'
    rounded: '{rounded.md}'
  tool-step:
    text: '{colors.ink-secondary}'
    font: '{typography.label}'
  permission-card:
    border: '{colors.status-waiting}'
    border-width: 2px
    background: '{colors.surface-base}'
    rounded: '{rounded.md}'
  error-card:
    border: '{colors.status-remove}'
    border-width: 2px
    rounded: '{rounded.md}'
  change-card:
    border: '{colors.border-frame}'
    name: '{typography.label}'
    added: '{colors.status-add}'
    removed: '{colors.status-remove}'
    live-dot: '{colors.status-waiting}'
  button-allow:
    border: '{colors.status-add}'
    text: '{colors.status-add}'
    min-height: '{spacing.touch}'
    rounded: '{rounded.sm}'
  button-deny:
    border: '{colors.status-remove}'
    text: '{colors.status-remove}'
    min-height: '{spacing.touch}'
    rounded: '{rounded.sm}'
  sheet:
    background: '{colors.surface-raised}'
    border: '{colors.border-frame}'
    rounded: '{rounded.md}'
  menu:
    background: '{colors.surface-raised}'
    border: '{colors.border-frame}'
    item-height: '{spacing.touch}'
  diff:
    added-line: '{colors.status-add}'
    removed-line: '{colors.status-remove}'
    font: '{typography.code}'
  connection-bar:
    background: '{colors.status-waiting}'
    text: '{colors.surface-sunken}'
---

## Brand & Style

Omnod looks like it belongs on the user's Omarchy desktop and next to omalauncher on the phone: dark, flat, thin framed tiles, a little terminal flavour. It wears the user's own theme instead of a brand of its own. Content (the conversation and the code) is the loudest thing on screen; chrome stays thin.

## Colors

Omnod has no fixed palette. The server reads the active Omarchy theme while it runs and maps its roles onto the tokens above; a theme switch recolours the open page without a reload. Without Omarchy, the fallback is the values shown.

- **Surfaces:** `{colors.surface-base}` for screens, `{colors.surface-raised}` for sheets, cards and the menu, `{colors.surface-sunken}` for the tab strip and code gutters.
- **Ink:** `{colors.ink-primary}` for reading text, `{colors.ink-strong}` for the user's own messages and titles, `{colors.ink-secondary}` for steps, hints and meta.
- **Frames:** `{colors.border-frame}` draws every tile and divider.
- **Accent:** `{colors.accent}` marks the current tab, focus and the send button; never decoration.
- **Status:** `{colors.status-add}` and `{colors.status-remove}` for added and removed lines and Accept/Reject; `{colors.status-waiting}` for permission cards, live "changing" dots and the waiting agent.
- **Contrast rule (WCAG 2.2 AA):** before use, Omnod checks each text colour against the surface it sits on. If it is below 4.5:1 (3:1 for frames and icons), Omnod moves its lightness away from the surface until it passes, keeping the hue. Tokyo-night's `dark_foreground` (2.8:1) is lifted this way.

## Typography

No downloaded fonts: Android's own families only.

- `{typography.body}` (sans-serif) for chat replies, buttons and sheet text.
- `{typography.label}` (monospace) for the nerdy bits: file names, `+4 −1` counts, the header, tool steps.
- `{typography.code}` (monospace) for code and diffs.
- Text scales with Android's font-size setting; nothing truncates important text at the largest size.

## Layout & Spacing

Scale 4 / 8 / 12 / 16 px. Every tap target is at least `{spacing.touch}` square. Single column, portrait first; one surface at a time (see [EXPERIENCE.md, Information architecture](EXPERIENCE.md#information-architecture)). Screen margins `{spacing.3}`.

## Elevation & Depth

Flat. No shadows. Layers are told apart by surface tone and a `{colors.border-frame}` frame; sheets slide over chat on `{colors.surface-raised}`.

## Shapes

Small corners: `{rounded.sm}` for buttons and chips, `{rounded.md}` for cards, sheets and the menu. No pills, no large radii: framed tiles, the omalauncher way.

## Components

- **Header** — agent icon left, project name, live-change count, ☰ right; `{typography.label}`.
- **Agent icon** — a small pixel creature of Omnod's own in `{colors.accent}`: it bobs while the agent works and sits still while the agent waits. One sprite for every agent in the alpha; E07 adds the yellow glow.
- **Prompt bar** — a framed text field and an ↑ send icon (no mic: dictation is the keyboard's) in `{colors.accent}`; every part at least `{spacing.touch}` tall. The agent is chosen in the agent quick view, not here.
- **Messages** — the user's in an `{colors.accent}` frame with `{colors.ink-strong}` text; the agent's in a `{colors.border-frame}` frame.
- **Tool step** — one monospace line in `{colors.ink-secondary}`, such as `▸ edit header.css`; tapped, it unfolds the call's input and output in framed `{colors.surface-sunken}` blocks, monospace and wrapped (an error output framed in `{colors.status-remove}`).
- **Permission or question card** — 2px `{colors.status-waiting}` frame, what the agent wants in plain words, then Allow and Deny side by side.
- **Auto-allowed line** — with "allow all" on, a quiet tool-step line: `allowed: edit header.css`.
- **Error card** — 2px `{colors.status-remove}` frame, "session ended", the agent's last error, and Start again.
- **Change card** — `✎`, file name, `+n` in `{colors.status-add}`, `−n` in `{colors.status-remove}`; no dot and no diff lines (the user, 2026-12-11: counts frozen at the turn's end). A hand edit makes no card (the user, 2026-12-12: saving accepts it); one that could not be staged shows in Changes tagged `yours`.
- **Sheet** — `{colors.surface-raised}`, framed, slides from its edge over chat, about 85% of the width so chat peeks out.
- **Menu** — framed `{colors.surface-raised}` list under ☰; rows `{spacing.touch}` tall.
- **Diff** — `{typography.code}`, added lines tinted `{colors.status-add}`, removed lines tinted `{colors.status-remove}`, each also marked `+` or `−` so colour is never the only signal.
- **Connection bar** — a thin `{colors.status-waiting}` bar along the top while the phone has lost the server.

## Do's and Don'ts

| Do | Don't |
|---|---|
| Take every colour from the active theme's roles | Hard-code a brand palette |
| Lift a failing colour until it passes AA | Ship a theme pair below 4.5:1 for text |
| Thin frames and tone for layers | Shadows, gradients, glows (the waiting agent's glow is the one later exception, E07) |
| Monospace for file names, counts and code | Monospace for long chat replies |
| Android's own fonts | Download or bundle font files |
