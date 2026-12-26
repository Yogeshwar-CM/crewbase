# Changelog

All notable changes to Crewbase. Versions follow [semver](https://semver.org).

## Unreleased

On `main`, coming in the next release.

### Added
- **Telegram bridge.** Talk to any bot or channel from your phone, get routine results and answer approvals with a tap; pair accounts with a one-time code (#4).
- **Backup model.** When a bot's main CLI hits a usage or rate limit, the turn is answered on its backup CLI or model, and the thread says so (#19).
- **Provider status.** Each agent CLI shows Ready, Needs sign-in or Not installed, with help for failures and a Retry (#20).
- **Guided first run.** Pick an agent, a folder and a job, and get the first answer (#21).
- **Search from `⌘K`.** Messages, files and routines, jumping to the exact message (#22).
- **Update notes.** An "Update to vX" pill when a new version is out, and a "What's new" note after you update (#23).
- **Never miss an approval or a result.** Tray icon, notifications and a badge; on Windows and Linux, closing the window keeps the crew running (#26).
- **Usage and Library.** Tokens and runs per bot and per day, and every file your crew made (#27, #28).

### Changed
- Smoother chat: exit animations, message entry, Copy, loading skeletons (#24).
- The desktop app keeps its port and window size, and copes with a busy port (#25).

### Fixed
- The phone-width title bar no longer overlaps, and What's new has proper padding (#29).

## 0.4.0 (2026-12-20)

See the [v0.4.0 release](https://github.com/Yogeshwar-CM/crewbase/releases/tag/v0.4.0).
