# Epic claude usage tracker

A tiny Chrome extension for **claude.ai**. It does two things:

- keeps your **usage limits** always on screen: the 5-hour session and the week, with reset times
- adds the missing **sidebar tools**: color labels, multi-select, move and delete for several chats at once

![Usage limits, color labels and several selected chats](docs/preview.png)

**[Download ZIP](https://github.com/savelliysharckov-cloud/epic-claude-usage-tracker/archive/refs/heads/main.zip)** · [how to install](#install-2-minutes)

## Usage limits

![Usage widget: normal, close to the limit, compact](docs/usage.png)

- updates by itself: after every Claude reply, when you come back to the tab, and once a minute
- grey bars turn soft yellow from 70% and soft red from 90%
- drag it anywhere, resize it, collapse it into one line; it remembers

| action | what it does |
|---|---|
| drag | move it |
| click | refresh now |
| double-click | compact one-line mode |
| drag the top-right corner / pinch on the trackpad | resize, 50–500% |
| double-click the corner | back to default size |

## Color labels

<img src="docs/colors.png" width="310" alt="Chats in the sidebar with color labels">

Seven colors for chats, like clip labels in Premiere Pro.

1. **⌘-click** a chat in the sidebar (**Ctrl-click** on Windows) to select it, or several chats.
2. Press **1–7**, or click a color dot in the bar that appears.
3. To remove a color, select the chat and press **0**, or click the crossed-out dot.

## Select, move and delete several chats

| select | move to a project | delete |
|---|---|---|
| <img src="docs/select.png" width="260" alt="Three chats selected"> | <img src="docs/move.png" width="260" alt="List of projects to move chats to"> | <img src="docs/delete.png" width="260" alt="Delete button asking for confirmation"> |

| action | what it does |
|---|---|
| ⌘-click / Ctrl-click a chat | select or deselect it |
| Shift-click a chat | select everything between it and the last selected chat |
| **move** | move the selected chats to a project, or out of one |
| **delete**, twice | the first click asks `delete N?`, the second deletes. Backspace twice does the same |
| Esc or × | deselect |
| drag the bar / double-click it | move the bar anywhere / put it back in the sidebar |

A plain click opens a chat as usual.

On a fresh install the bar opens partly over the usage widget. Drag either one aside once; both remember their place.

> **Deleting is real:** the chats are deleted from your Claude account, and the extension has no undo.
>
> ⌘-click in the sidebar now selects a chat instead of opening it in a new tab. Use the middle mouse button for that.

## Install (2 minutes)

Works in Chrome, Arc, Brave and Edge.

1. [**Download ZIP**](https://github.com/savelliysharckov-cloud/epic-claude-usage-tracker/archive/refs/heads/main.zip) and unzip it.
2. Move the `epic-claude-usage-tracker-main` folder somewhere permanent (e.g. Documents). The browser loads the extension from it.
3. Open `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the folder.
6. Reload claude.ai.

### Update from an older version

Download the ZIP again and copy its files over the ones in your extension folder. Then press ⟳ on the extension's card in `chrome://extensions` and reload claude.ai. Keep the same folder, so your settings and labels stay.

## Privacy

- Usage numbers are the ones claude.ai shows in **Settings → Usage**, read with your existing claude.ai session.
- Color labels are stored only in this browser. They don't sync to other devices.
- Move and delete send requests only to claude.ai, and only when you press the buttons.
- Nothing is sent anywhere else; no analytics.

The claude.ai endpoints are undocumented, so an update on their side can break something. If the tracker shows `usage: n/a` or the bar shows an error, open an issue.

Screenshots show a demo page with made-up chats.

## Credits

Made by [Saveliy Sharkov](https://instagram.com/savelliy). Font: [Martian Mono](https://github.com/evilmartians/mono) by Evil Martians, SIL Open Font License 1.1.
