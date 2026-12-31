# Commander

Electron app for non-developers to work on documents with Claude: chat left, file tree middle, document viewer right. README.md covers what it does for the user.

## Commands

- `npm start`: build and run
- `npm run demo`: scripted replies on sample documents, no sign-in needed
- `npm test`: runs `test/run.js`, `test/viewer.js` and `test/engine.js`. `HEADLESS=1` runs them without windows on Linux. `COMMANDER_APP=<path>` tests a packaged app with the last two
- `npm run python`: fetch the Python that Claude uses for documents, into `vendor/`
- `npm run release`: installers for this computer, into `release/`
- `npm run login`, `npm run account`: subscription sign-in and its status, for developers
- `npm run sample`: regenerate `sample/` after editing `scripts/make-sample.js`

`dist/`, `vendor/` and `release/` are generated. The interface is plain JavaScript bundled by esbuild, with no framework and no TypeScript.

## Rules that must not break

1. **Subscription only.** Never send anything on an API key. `subscriptionEnv` strips keys from the environment and `billingProblem` checks the sign-in before the first message. Don't add an API key option.
2. **Claude stays inside the open folder.** Inside, it acts without asking. The person's other folders are refused, never asked about. The engine's `blockReads/WritesOutsideWorkingDirectories`, the command sandbox and `forbidden` do this. All are in `src/main/limits.js`.
3. **Nobody is asked to approve anything.** Auto mode's safety check reviews commands and internet access, which is otherwise open. When it hands a decision back or can't answer, `decide` refuses. Never approve a command there.
4. **If commands can't be sandboxed, they are turned off,** not run unprotected.
5. **It is a viewer.** No edit, undo, keep or save buttons, no menus, no toolbars. New abilities become tools that Claude can call (see `tools()` in `agent.js`).
6. **Keep the interface minimal.** The owner has repeatedly asked for less on screen. Don't add visible controls without being asked. A blue Norton Commander theme was tried and rejected; only the branch lines in the tree stayed.
7. **Opened files are untrusted.** Parse them in the renderer, never in the main process. Insert text with `h()`, not `innerHTML`; Markdown goes through DOMPurify. HTML files show in a sandboxed frame without scripts or network.
8. **Use the person's own Claude Code.** Don't ship one, and never handle passwords or tokens: signing in happens in Claude Code and the browser.
9. **Write for non-developers** in everything the app says: plain words, no jargon.

## Layout

| File | Job |
|---|---|
| `src/main/main.js` | Window, `app://` and `doc://` protocols, IPC handlers |
| `src/main/limits.js` | Billing and folder limits |
| `src/main/agent.js` | One Claude conversation per tab, through `@anthropic-ai/claude-agent-sdk`; the app's own tools |
| `src/main/claude.js` | Finds, installs and signs in to Claude Code |
| `src/main/updates.js` | New versions of the app |
| `src/main/workspace.js` | Lists files, stores versions, works out what changed, restores |
| `src/main/demo-agent.js` | Scripted stand-in for `npm run demo` |
| `src/ui/app.js` | Tabs, chat, document pane, keys |
| `src/ui/tree.js` | File tree with branch lines |
| `src/ui/viewer.js` | Shows each file type, and the marked changes |
| `src/ui/word.js`, `xlsx.js`, `pptx.js`, `mail.js` | One file type each, loaded only when needed |
| `src/ui/formulas.js` | Works out Excel results that are missing from the file, as after Python has saved it |
| `src/ui/zip.js` | Opens Office files and refuses ones made to fill up the memory |
| `src/ui/extract.js` | Reads text and cells from documents and compares two versions |
| `scripts/get-python.js` | Python with Word, Excel, PowerPoint and PDF libraries, shipped with the app |
| `electron-builder.config.js`, `install.sh`, `.github/workflows/release.yml` | Installers and publishing |

## How it fits together

- **Tabs:** each has its own chat, open document and Claude session. Tabs on the same folder share one `Workspace`. Tabs and chats are saved in `tabs.json` in the app's data folder and resumed by session id.
- **Changes:** `checkpoint()` runs before every message, saves a version and resets the marks. The marks aren't reset while Claude is still working on the same folder in another tab.
- **Comparison:** `compare()` turns both versions into paragraphs, lines or cells. Word formatting changes aren't detected.
- **Events:** `agent.js` turns SDK messages into small events (`delta`, `text`, `tool`, `show`, `need`, `notice`, `error`, `done`) that `app.js` draws.
- **Setting up:** when Claude Code is missing, too old or signed out, `agent.js` emits `need`. `app.js` shows one card with one button, then sends the waiting message again.

## Tests

`test/engine.js` runs the Claude Code on this computer against a local stand-in server with a made-up sign-in, so it costs nothing. People's Claude Code updates itself, so run this test on each new version. The stand-in can't play the part of the safety check. An API key is always set there to prove that it isn't used. Extend `SCRIPT` to test new behaviour. When you touch `limits.js`, run it on a machine where the sandbox works.

Screenshots land in `test/shots/`. Look at them after any visual change.

## Not done yet

- **Nothing has been run on a Mac:** the app, the sandbox, signing in and the installer
- Apple signing. Without it, the Mac app can't be opened from the .dmg by double-clicking and can't update itself
- Charts and pictures in Excel sheets, and tab stops in Word page headers
- Old `.doc`, `.xls` and `.ppt` files can't be shown
- Windows: commands stay off because the sandbox doesn't run there
- Anthropic's approval before giving the app to other people
