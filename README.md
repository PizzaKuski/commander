# Commander

A desktop app for working on documents with Claude, made for people who aren't developers.

- **Left:** the chat with Claude. File names in it are links.
- **Middle:** your folder as a tree, with `+` and `−` on the files Claude just changed.
- **Right:** the open document.

It is a viewer, not an editor. To change, undo or open something, ask Claude: "move the launch to 15 June", "undo that", "show me the proposal".

## Install it

Works on Mac and on Linux with apt, dnf, zypper or pacman. Open the Terminal app, paste this line and press Enter:

```
curl -fsSL https://github.com/OWNER/REPO/releases/latest/download/install.sh | sh
```

It installs Commander, and Claude Code if you don't have it. On Linux you may be asked for your password. Then open Commander from your apps and choose a folder. The first time you write to Claude, a button takes you to your browser to sign in with your Claude subscription.

Windows isn't supported yet.

## What it shows

| Kind | Files |
|---|---|
| Word, Excel, PowerPoint | docx, xlsx, pptx, with their formatting |
| Documents | pdf, markdown, web pages, text, emails (eml) |
| Tables | csv, tsv |
| Pictures and recordings | png, jpg, gif, webp, svg, iPhone photos (heic), mp4, mov, mp3 and more |

Anything else, such as old .doc files, opens in its own app. Charts and pictures inside Excel sheets aren't shown yet, and web pages are shown without their scripts.

## What it costs

The app uses the Claude Code on your computer, signed in with your Claude subscription, and counts toward your plan's normal limits. It never uses API billing: API keys on your computer are ignored, and if the sign-in isn't a subscription, nothing is sent.

If you have turned on usage credits in your Claude account, Claude can keep going past your plan's limits at extra cost. You control that in your Claude settings, not here.

Before you give the app to other people, ask Anthropic. It doesn't allow products to offer claude.ai sign-in without its approval ([Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)).

## What Claude can touch

- **Inside the open folder:** everything, without asking.
- **Your other folders:** nothing. Files there can't be read or changed, and commands can't see them.
- **The internet:** Claude can search, open pages and download. Claude's own safety check (Auto mode) reviews risky actions and blocks the ones that look harmful. It isn't perfect, so be careful with folders that contain documents from people you don't trust.

Hidden files (names that start with a dot) are left out of the tree, and Claude's file tools are kept away from changing them.

## Undo

Before each message, the app keeps a copy of the folder, up to 20 versions back, outside the folder itself. Claude restores from these when you ask. Files over 25 MB aren't copied, so they can't be restored.

The marks show what your latest message changed and clear when you send the next one. `+` and `−` count paragraphs in Word, PowerPoint, Markdown, emails and web pages, cells in Excel, and lines in everything else.

## Keys

Use Cmd on a Mac and Ctrl on Linux.

| Key | Does |
|---|---|
| 1 to 9 | Switch tab |
| T, W | New tab, close tab |
| O | Open another folder (or click the folder name) |
| D | Show or hide the change marks |
| Shift + O | Open the document in its own app, such as Word |
| +, −, 0 | Zoom |

## Develop

You need [Node.js](https://nodejs.org) 22 or newer. On Linux, also `bubblewrap` and `socat`.

```
npm install
npm run python           # once: the document tools Claude uses
npm start
npm run demo             # scripted replies on sample documents, no sign-in needed
npm test                 # HEADLESS=1 npm test runs it without windows on Linux
npm run release          # installers for this computer, in release/
```

To publish a version, put the project in a public GitHub repository, set the version in `package.json` and push a tag such as `v0.2.0`. GitHub then builds, tests and publishes the installers for Mac and Linux, and installed copies update themselves. Replace `OWNER/REPO` above with your repository.

`CLAUDE.md` explains how the code is laid out and what is planned next.
