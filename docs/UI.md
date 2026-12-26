# crewbase UI spec (v0.3 rework)

> **Historical.** This is the v0.3 plan, kept for reference. The README and the code describe Crewbase as it is now.

Goal: feel like a native, premium dev tool, in the family of T3 Code, Linear, Zed and Raycast.
It should be quiet and dense, keyboard-first, with every pixel intentional. No emoji, no
cartoon icons, no gratuitous color, and no three stacked rows of tabs.

## What's wrong today (v0.2)

1. **Chrome overload.** A preset bar, plus per-pane text tabs ("Chat Diff Files PRs Terminal")
   repeated in every pane, plus a pane selector = three header rows. Headers fight with content.
2. **Flat hierarchy.** Everything has the same weight, so the focused pane isn't obvious.
3. **One session per bot.** T3 Code's core loop is many threads per project. We need many sessions per bot.
4. **No command palette and no status bar.** Power users can't drive it from the keyboard.
5. **Run details are scattered.** Cost, tokens, session and the full tool log have no home.
6. **The composer is a plain input.** The bot, model and permission aren't visible or switchable where you type.

## Concept: "The crew is the color"

crewbase looks like a precise, quiet instrument. The chrome (sidebar, panes, menus, text)
is strictly monochrome: hairline borders, tabular numerals, calm surfaces. **The only real
color in the app comes from the bots themselves.** Each bot is a living *orb*, a soft
glowing sphere with its own palette, and that color follows the bot everywhere: its orb, a
thin tint on its name, its running indicator, and the accent line on a pane showing it.
A screen with three bots working is lit by three colors, and nothing else is shouting.

### Orbs (replace all icon/emoji avatars)

- A bot's identity is an **orb**: a circle filled with a soft radial + conic gradient built from 2–3 hues derived deterministically from the bot's handle (hash, then a base hue, then 2 neighbors at ±25–40° with different lightness), plus an inner highlight (top-left white radial at ~35% opacity) and a faint outer glow in the base hue.
- No letters, glyphs or emoji on the orb. It's an abstract presence, like a voice-assistant orb.
- **States** (animate only transform, opacity and background-position; 60fps):
  - idle: still
  - running: the conic gradient rotates slowly (3s/turn) and the glow breathes (scale 1 to 1.06, 1.6s ease-in-out)
  - failed: one quick red ring pulse
  - unread: a small dot at bottom-right
- Sizes: 16 (sidebar), 22 (message), 40 (inspector card), 72 (empty state). Render it as a component `<Orb seed={handle} size state />` using CSS gradients (no canvas), with `prefers-reduced-motion` respected.
- The `emoji` field on bots now stores an optional **hue override** ("hue:210"). If it's absent or not in that format, derive the hue from the handle. New Bot / Bot settings offer a "Color" row of 10 swatch orbs plus "Auto".
- A bot's base hue is exposed as a CSS variable `--bot-hue` on its message, pane and row, so names, running bars and pane accent lines use `oklch(0.75 0.12 var(--bot-hue))`.

### Themes

These are a first-class feature (Settings → Appearance, and palette "Theme: …"). They're stored in localStorage, applied as `data-theme` on `<html>`, and "System" follows `prefers-color-scheme` between the two defaults. Each theme defines the full token set (surfaces, borders, text, brand accent, code bg, orb lightness/saturation so orbs harmonize):

| Theme | Feel |
|---|---|
| **Graphite** (default dark) | neutral zinc near-black, white primary buttons, violet focus |
| **Paper** (default light) | warm off-white (#fbfaf8), ink text, soft graphite borders |
| **Midnight** | deep blue-black (#0a0d14), cool slate text, electric blue accent |
| **Ember** | warm charcoal (#120f0d), parchment text, amber accent |
| **Fjord** | muted arctic dark (#1b2028), frost text, teal accent (Nord-like but our own values) |

Switching themes cross-fades in 180ms: transition the background-color, color and border-color tokens on `html`, only while switching.

### Motion (fast, smooth, never in the way)

Use `motion` (installed: `import { motion, AnimatePresence } from "motion/react"`) for enter/exit and layout. Use CSS transitions for hovers.

- **Durations**: hover 90ms, menus/popovers 140ms (opacity plus scale 0.97 to 1 from the anchor origin), palette/dialogs 170ms (opacity plus y 6px to 0 plus scale 0.985 to 1), drawers/inspector 200ms slide. Easing `[0.2, 0.8, 0.2, 1]`, or spring `{ type: "spring", stiffness: 520, damping: 38 }` for layout.
- **Messages**: new ones fade and rise 4px over 140ms. Streaming text never re-animates. The work log rows slide in, and the collapse to the summary uses height auto layout animation.
- **Panes**: splitting or closing animates the siblings' size with layout spring. Maximize zooms smoothly. Divider drag is 1:1 with no lag.
- **Sidebar/inspector**: collapse with width animation. Content doesn't reflow mid-animation (fixed inner width, clipped).
- **Lists**: the active-row highlight slides between items with a shared `layoutId` (sidebar, palette, tabs, segmented controls).
- **Running**: orbs animate, and the run bar has a thin indeterminate shimmer line in the bot's hue.
- Never animate on first paint of long lists. Keep total animation work off the main thread where possible (transform/opacity). Respect `prefers-reduced-motion` (disable movement, keep fades at 80ms).

## Information architecture

```
┌ Title bar (38px, drag region) ─────────────────────────────────────────────────┐
│ [◧]  Atlas › Retry middleware        [ ⌕ Search or run a command…  ⌘K ]  [▦][◨] │
├────────────┬───────────────────────────────────────────────────┬──────────────┤
│ Sidebar    │ Workspace (tiling panes)                          │ Inspector    │
│ 260px      │ ┌ pane header 34px ───────────────┐┌─────────────┐ │ 320px, ⌘I    │
│ ⌘B toggles │ │ ◉ Atlas · Retry middleware  ⋯ ⧉ ✕││ Diff · api   │ │ bot card     │
│            │ │                                  ││              │ │ current run  │
│ CREW       │ │   chat column (max 760px)        ││              │ │ tool timeline│
│ ▾ ◉ Atlas  │ │                                  ││              │ │ memory       │
│    Retry…  │ │                                  ││              │ │              │
│    + New   │ │ [composer card]                  ││              │ │              │
│ ▸ ◉ Forge  │ └──────────────────────────────────┘└─────────────┘ │              │
│ CHANNELS   │                                                   │              │
│  # launch  │                                                   │              │
│ ─────────  │                                                   │              │
│ Routines   │                                                   │              │
│ Skills     │                                                   │              │
│ Settings   │                                                   │              │
├────────────┴───────────────────────────────────────────────────┴──────────────┤
│ ● Connected   2 running   Standup in 3h   claude ✓ codex ✓ gemini – opencode ✓ │ status bar 24px
└────────────────────────────────────────────────────────────────────────────────┘
```

- **Title bar**:
  - In Electron on macOS, leave 78px on the left for the traffic lights (`window.crewbaseDesktop?.platform === "darwin"`). The bar is a drag region (`-webkit-app-region: drag`); its buttons are `no-drag`.
  - Contents: sidebar toggle, then a breadcrumb for the focused pane, then a centered palette trigger, then a layout menu (presets, save current, reset) and an inspector toggle.
- **Sidebar**:
  - **Crew** is a tree. Each bot row shows avatar, name and a status: a spinner while running, otherwise a small provider glyph. Expanding a bot lists its sessions (DM threads), newest first, then "New session". Clicking a session opens it in the focused pane. ⌘-click opens it in a split.
  - **Channels** lists `#name` with a member count on hover.
  - The footer has Routines, Skills and Settings, plus a "New bot" button.
  - Rows are 28px with 12px horizontal padding, and the sidebar is resizable (200–360px).
- **Workspace**: a binary split tree (existing `layout.ts`).
  - **Pane header** (34px, one row only): a kind icon plus title (for chat, the bot avatar and session name; for others, "Diff · <dir name>").
  - Actions appear on hover, or always on the focused pane: a "view" menu (switch kind, with icons and shortcuts), split right, split down, maximize, close.
  - The focused pane gets a 1px accent line at the top of its header. Unfocused panes dim their header text.
  - Source and directory pickers move inside each view's own toolbar, not the pane header.
- **Inspector** (toggle ⌘I) shows the context of the focused chat pane:
  - Bot card: avatar, name, job, provider and model, permission, workspace path with a copy button.
  - Current or last run: status, elapsed time, tokens, cost, session id.
  - Full tool timeline: every tool call, expandable to show input and output.
  - MEMORY.md preview with "Edit".
- **Status bar**: connection dot, running count (click for a popover list with Stop buttons), the next routine fire time, providers detected (glyph + check/dash), and the version.
- **Command palette (⌘K)**: fuzzy search, grouped. Arrow keys plus Enter; Esc closes.
  - **Go to**: bots, sessions, channels, pages.
  - **Open view**: Diff / Files / Terminal / PRs for the focused bot's workspace, in a split.
  - **Layout**: presets, split, close pane.
  - **Create**: bot, session, channel, routine, skill.
  - **Run**: routine now.
  - **Toggle**: theme, inspector, sidebar.

## Chat

- The column is centered with max-width 760px and 24px gutters.
- **User messages** are a subtle rounded card (bg-elevated, 12px radius) aligned right, with max-width 85%.
- **Bot messages** have no bubble: a 22px avatar, then name, time and a subtle provider tag, with markdown body text at 14px/1.6.
- **Work log** (replaces the tool-call chips):
  - Shows inline in the bot message while running. One row per tool call: an icon by type (terminal for shell/Bash, file-pen for edit/Write/apply_patch, file for read, search for grep/glob/web_search, globe for fetch, plug for MCP, otherwise wrench), the tool name, a one-line input summary (command, path or query, truncated) and a status (spinner / check / x).
  - When the run ends, collapse it into a summary like "Ran 3 commands · Edited 2 files · Read 4 files", which expands on click. A row expands to show input and output in mono, capped at 240px with scroll.
- **Streaming**: a blinking caret at the end of the text. Above the composer, a slim run bar: "Atlas is working · 0:12 · Stop (Esc)".
- **Hover actions** on messages: Copy, Retry (resends the previous user message), Open workspace diff in a split.
- **Failed runs** show a red-tinted callout with the error, plus a "Retry" button.
- **Code blocks** have a header with the language and a copy button, and use mono 12.5px with no wrapping.
- **Empty session**: the bot avatar large, name, job, then 3 suggestion chips built from the bot's enabled skills (`/daily-brief`, `/review`, …) plus "Ask anything".
- **Composer**: a rounded 12px card with an auto-grow textarea (1–10 lines). The toolbar below it has:
  - Left: in a channel, a "To" chip with mention targets; in a DM, the bot chip. Then a model chip (popover: edit the model string for this bot, with presets per provider) and a permission chip (shield icon; Read-only / Workspace / Full, where Full is amber).
  - Right: a send button (arrow), which becomes a Stop button (square) while running.
  - `@` and `/` autocompletes are popovers anchored to the caret line.

## Visual system

- **Fonts**: `--font-sans: "Inter", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;` and `--font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;`. Set `font-feature-settings: "cv11", "ss01"`. Don't load webfonts from a CDN (the desktop app must work offline); rely on the stack.
- **Type scale**: 11px meta/uppercase labels (tracking 0.04em), 12px secondary UI, 13px base UI, 14px chat body, 15px dialog titles, 20px empty-state titles. Use weights 400/500/600 only.
- **Color**: the chrome stays monochrome per theme (see Themes). Each theme has **one** brand accent (`--accent-brand`) used ONLY for the focus ring, links and the selected palette item. Running indicators and pane accent lines use the *bot's* hue. Primary buttons stay neutral (white on dark / near-black on light) like T3 Code. Status colors: success green, warning amber, danger red, all as soft backgrounds with readable text.
- **Radii**: 6px controls, 8px menus/cards, 12px composer/dialogs.
- **Borders over shadows**: use 1px `--border-subtle`. Shadows only on floating layers (menus, palette, dialogs).
- **Icons**: `lucide-react` (installed) everywhere at 16px (14px in dense rows), `strokeWidth={1.75}`. No emoji anywhere in the UI.
- **Provider marks**: keep the monochrome SVG glyphs in `Icons.tsx` (Claude, OpenAI/Codex, Gemini, opencode), rendered in `currentColor` and tinted only in the provider badge.
- **Bot identity**: orbs only (see Concept). Remove `BotAvatar.tsx` glyph tiles everywhere.
- **Focus**: every interactive element has a visible 2px `--accent-brand` focus ring (`:focus-visible`).
- **Themes**: every theme must look right. Test each one.

## Keyboard

| Keys | Action |
|---|---|
| ⌘K | Command palette |
| ⌘B / ⌘I | Toggle sidebar / inspector |
| ⌘N | New session with the focused bot |
| ⌘\ / ⌘⇧\ | Split right / split down |
| ⌘W | Close the focused pane (never the last one) |
| ⌘1–⌘9 | Focus pane N |
| ⌘⇧M | Maximize/restore the focused pane |
| Esc | Stop the running reply in the focused chat (when the composer is empty), close popovers |

Use Ctrl in place of ⌘ on non-mac. Show shortcuts in menus and the palette using `<Kbd>`.

## Backend additions available for the UI

- `POST /api/threads` with `{ kind: "dm", botIds: [botId], name }` creates a new session with that bot. `{ name, botIds }` without `kind` still creates a channel.
- `PATCH /api/threads/:id` with `{ name }` renames a session or channel.
- A DM thread's `name` is its session title. The first session of each bot is named after the bot handle; the UI should show it as "General".
