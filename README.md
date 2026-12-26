🌐 **English** | [한국어 (Korean)](README.ko.md)

# Silly-SlashieWorkroom

An all-in-one SillyTavern workroom extension for fast chat editing, search/replace, text diffing, message management, sticky/structured notes, navigation, and roleplay utilities via slash commands and floating panels.

> [!IMPORTANT]
> **Language Notice**: **This extension does NOT provide an English UI version.** All modals, panels, settings labels, alerts, `/fempov` & `/quickau` prompts, and `/naming` datasets inside the extension itself are written in **Korean**.

> - Open the built-in command directory anytime with `/slashie` (grouped by category or sorted `A–Z`).
> - Customize highlight colors, scroll offset %, reasoning-block ignoring, translation-first search/replace, Ctrl+F shortcut interception, multi-delete toolbar buttons, Quick Reply button shapes (7 styles, incl. theme-adaptive Air-cap & illustrated Cookie / M&M Cookie), and sticky note styling via `/edit` (alias `/editmode`).

---

## Installation

Install from SillyTavern's **Download Extensions & Assets** dialog using the repository URL:
`https://github.com/jjffdd1100-star/Silly-SlashieWorkroom`

Or clone directly into `data/default-user/extensions/Silly-SlashieWorkroom`.

---

## Slash Commands (34 Commands)

### 1. Search · Replace · Compare

| Command / Feature | Usage | Description |
| :--- | :--- | :--- |
| `/finds` | `/finds` · `/finds word` | Floating chat search with match highlights, prev/next jump, scroll-follow toggle, match list, range filter (`12-45`, `3,5,20-30`), and options (case, ignore spaces, whole word, ignore HTML tags). Uses cached drag selection if omitted. |
| `/change` | `/change` · `/change word` | Find & replace modal with single review (`one`), bulk replace with optional message ranges (`menu`), and match list (`list`). Supports editing original or translation fields (`display_text` / `magic_translation`) when translation-first is enabled. |
| `/difference` | `/difference` · `/difference 21 24` · `/difference 21-1 21-3` | Diffchecker-style resizable comparator for text, messages, or swipes (`msg-swipe`). Supports Split & Unified views, fold-equal toggle, similarity %, swap A↔B, A/B locks, double-click/double-tap inline editing, and review queues. |
| **Textbox Find & Replace / Snapshots** | `Ctrl/Cmd + F` or top-right Save/Load · 🔍 buttons | Search & replace inside Character Description, First Message, Persona Description, World Info entry textareas, **Prompt Manager editor textarea** (`#completion_prompt_manager_popup_entry_form_prompt`), and Custom CSS (read-only search), plus a 24h snapshot save/load pill stored in `user/files/slashie-textbox-snapshots.json` that opens `/difference` to compare, inline-edit, apply either side, and optionally delete on exit. |
| **Chat Drag Quick Pill** | Drag-select text inside a single paragraph | Pops floating quick icons above selection to launch `/change` immediately or open Quick Replace/Insert (`◀`/`▶`) with context-matched editing. |

### 2. Message Edit · Move · Delete · Undo History

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/restore` | `/restore` | Undo history viewer for edits, deleted messages, and deleted swipes with diffs and 1-click restore. Off (`0` slots) by default; configure `0–5` slots in the `/restore` header (stored under `user/files/slashie-undo-history.json`, auto-expires after 24h). |
| `/move` | `/move 2 10` · `/move 2-5 10` | Moves a single message or range block to a target index cleanly without full chat reload. |
| `/undo` | `/undo` | Reverts the most recent `/move` order change. |
| `/dell` | `/dell` | Toggles enhanced multi-select delete mode (checkboxes, range-to-end helper button, and batch `/cut`). |
| `/collapse` / `/expand` | `/collapse 2-5` · `/expand 2-5` | Wraps or unwraps messages in collapsible `<details>` tags (syncs translation fields & preserves inner `<details>` blocks). |

### 3. Notes · Hidden & Swiped Messages

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/sticky` | `/sticky` | Draggable, 3-edge resizable sticky notepad (shrinkable down to a `32px` toolbar strip) with Markdown/safe inline HTML `</>` preview, interactive checklists, fenced-code copy buttons, and auto-hiding toolbar. |
| `/stickypad` | `/stickypad` | 2-column structured notepad saved in `user/files/slashie-stickypad.json` with drag-reorder, nested indentation depth, star highlight toggle, collapsible toolbar (bullets, indent/outdent, checklist, codeblock, copy-all, in-note search), Markdown + safe inline HTML `</>` preview, and live character count. |
| `/hidden` | `/hidden` | Lists hidden (`is_system`) and `/hidealarm`-protected messages with per-chat scroll pin and inline hide/unhide toggles. |
| `/hidealarm` | `/hidealarm 5` · `/hidealarm 0-5` | Protects specific messages and triggers a persistent warning if they later become hidden. |
| `/swiped` | `/swiped` | Lists messages that have multiple swipes (`current/total`) with click-to-jump. |

### 4. Chat Navigation

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/goto` | `/goto 15` | Immediately jumps to the target message index using SillyTavern's native `/chat-jump` batch loader (`showMoreMessages`), with smooth scroll animation and post-jump message highlight flash removed. |
| `/up` / `/down` | `/up` · `/down` | Scrolls directly to the top or bottom of the chat. |
| `/chat-button` / `/chat-bottom` | `/chat-button` · `/chat-bottom` | Steps scroll up or down one message boundary at a time. |
| `/message-button` / `/message-bottom` | `/message-button` · `/message-bottom` | Jumps to the topmost visible message (and opens its extra menu) or the bottom of the lowest visible message. |
| `/message-mb` | `/message-mb` | Scrolls to the Memory Books boundary divider and returns its message index. |

### 5. Character Adaptation & Utilities

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/fempov` | `/fempov` · `/fempov [desc\|grt\|both] [1\|1-3]` | Converts AnyPOV character descriptions, first greetings, or alternate greetings (`1` or `1-3`) into FemPOV using the active API or a selected Connection Profile **without changing your active Connection Profile**, then opens `/difference` review. |
| `/quickau` | `/quickau` · `/quickau [desc\|grt\|both] prompt` | Rewrites character description and/or first greeting for any AU setting shift via Connection Profile **without changing your active Connection Profile**, then opens `/difference` review. |
| `/naming` | `/naming` · `/naming kr` · `/naming en` · `/naming 성준` | Offline random Korean (modern / retro / historical) and English name generator, Korean given-name phonological surname recommender, + bidirectional English name↔nickname dictionary (no AI calls). |
| `/convert` | `/convert` | 10-tab bidirectional unit converter: Height, Length, Weight, Temp, Speed, Volume, Age (zodiac), D-day, USD (`$`) / GBP (`£`) to KRW with editable exchange rates. |
| `/clip` | `/clip` · `/clip 2-5` | Strips formatting/reasoning noise and copies cached drag selection, input box text, specified message range, or full chat to clipboard. |
| `/word` | `/word` · `/word 2` · `/word 2-5` | Counts characters (with/without spaces), words, and tokens for a range, string, or full chat in a sticky closeable toast. |
| `/fonta` / `/fontb` | `/fonta heart` · `/fontb bold Hello` | Searches FontAwesome icons & Unicode hex codes (`/fonta`) and converts text into 26 Unicode font styles (`/fontb`). |

### 6. Settings & Maintenance

| Command | Usage | Description |
| :--- | :--- | :--- |
| `/slashie` | `/slashie` | Opens the searchable Slashie command catalog (Category / `A–Z`). |
| `/edit` (`/editmode`) | `/edit` | Opens the Slashie settings drawer (highlight styling, ignore reasoning, translation-first, Ctrl+F toggle, sticky note colors, delete UI toggle, 7 Quick Reply button shapes). |
| `/deletelocalStorage` | `/deletelocalStorage` | Opens a grouped `localStorage` inspector & cleaner panel (core vs extension keys). |
| `/deleteSlashielocalStorage` | `/deleteSlashielocalStorage` | Immediately clears Slashie's `localStorage` entries (`ws-edit-settings`, `slashie_undo_history`, `/hidden` pins) without a confirmation popup. |

---

## Automatic Background Enhancements

- **Global Slash Autocomplete & Message Range Helper**: Keeps argument autocomplete active without manual `Ctrl+Space` and adds rich message/swipe previews for commands taking indices or ranges.
- **Quick Reply Submenu Portal & Unified Menu**: Portals `.ctx-sub-menu` overlays cleanly to prevent scroll clipping, lets the whole grouped QR button open its menu, fixes upstream inverted `MenuItem.toggle()`, and prevents empty folder execution.
- **Character Sheet Edit Guard**: Prevents SillyTavern from unintentionally resetting/regenerating message `#0` when editing character sheet fields other than name/first greeting in fresh chats.
- **Regex Scroll & Preset Order Guards**: Prevents regex list jumps on toggle/modal actions and preserves disabled regex ordering across preset switches.
- **Regex Reload Toast Deduplication**: Suppresses duplicate regex-reload toasts triggered by same-API switching or rapid Connection Profile changes.
- **Chat Image Sharpness Fix**: Restores clean scaling (`image-rendering: auto`, `object-fit: contain`) for `.mes_img` attachments in chat.
- **iPadOS Safari Clipboard Fallback**: Falls back to `<textarea>` + `execCommand('copy')` on Safari when text starts with a `scheme:`-like prefix (e.g. `Name: ...`) to prevent WebKit URL percent-encoding on copy.
