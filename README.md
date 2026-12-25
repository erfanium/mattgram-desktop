# Mattgram

Mattgram is an unofficial desktop client for Mattermost, built with Electron, React, Tailwind CSS, and Vite.

## Run

From the repository root, with Node.js 24 LTS:

```sh
npm ci
npm start
```

Enter your workspace's HTTPS Mattermost URL and sign in with your username or email and password.

On Linux, run `npm run install:desktop` after installing dependencies to add Mattgram to your application menu. The install is per-user.

Run `npm test` on Linux for the Electron smoke test. It requires OpenSSL, `dbus-run-session`, GNOME Keyring, and `xvfb-run` (with `xauth`). The test starts a local mock server and uses a temporary profile and keyring, so no Mattermost account is needed.

Use the channel, direct message, bookmark, and thread icons to switch sidebar views. The team picker appears when you have more than one team. In **Direct**, use the plus button to start a conversation by username.

Click a conversation’s icon in its header or right-click the sidebar row to pick a built-in icon or emoji. **Use default** returns to the suggested icon. Your choices are saved on this device for your account.

A channel's pinned message appears in a bar under its header; click it to jump to the message (with several pins, each click moves to the next). Use the pin button on a message to pin or unpin it.

Press **Ctrl+P** or **Ctrl+F** (**⌘P** or **⌘F** on macOS) to search your joined channels, sidebar groups, direct and group messages, and message history across teams, including replies. Use the arrow keys to preview the full message and scroll through nearby indexed messages. Press Enter to open the result. When viewing an older message, use **Jump to latest messages** to return to the latest messages in the conversation.

Press **Ctrl+N** (**⌘N** on macOS) to open a direct message by username.

Use **Exclude messages from search index** in a conversation’s header to remove its indexed messages and skip future indexing. The conversation itself remains searchable. **Index messages for search** resumes indexing and backfills its history. These preferences are saved on this device.

Use **Search aliases** in a DM’s header to add alternate names, Persian spellings, or nicknames for that conversation. They are saved on this device and work alongside the person’s display name and username in global search.

The first history sync runs in the background. Opening a conversation indexes the messages it loads and prioritizes that conversation’s remaining history. Search uses on-device [SQLite FTS5](https://sqlite.org/fts5.html) with Persian/Arabic letter and digit normalization, diacritic folding, and half-space handling. Queries stay on the device. With **Stay signed in**, the message index is stored in the app’s private local data directory and removed on sign-out. Otherwise it stays in memory.

To rebuild the search index, open **Ctrl+P**, type `/reindex`, and press Enter. The app rebuilds the local index and rechecks conversation history in the background. Existing search results remain available during the history sync.

Channels are grouped using your Mattermost sidebar categories. Use **Bookmarks** to revisit saved messages, or **Threads** to see the threads you follow in the selected team, including unread replies. Bookmark messages from their action buttons and follow or unfollow a thread from its header.

Use the smile button on a message or reply to add an emoji reaction, hover over a reaction to see who added it, or click a reaction count to toggle your own. Type `@` in either composer and use the arrow keys and Enter to select a person. Click a hashtag to find matching messages in the current team. Profile photos appear where available, with initials as a fallback. Channels and direct messages show a preview of their latest message.

Use the trash button on your own message or reply to delete it from Mattermost. Deleting the original message also removes its thread.

Use **Copy message** in a message’s action bar to copy its text, including the original Markdown and any webhook attachment text. The action is also available in search previews.

On Linux, the client starts maximized. Press `F11` to toggle between maximized and restored window sizes. Drag a chat header or the empty space beside the sidebar toggle to move the window.

Hover over or focus a message to open its thread. The main timeline and thread keep separate drafts. Press Enter to send or Shift+Enter for a new line. Messages render Markdown and use Estedad for chat text when the font is available locally. Persian paragraphs render RTL even when they start with a mention or hashtag.

**Stay signed in** uses Electron’s OS-backed encryption. On Linux, enable your desktop keyring. Passwords are never saved.

Conversations open with recent messages and load older messages as you scroll. Open conversations check for updates while the window is visible. File attachments can be downloaded to `Downloads/mattgram`.

On Linux distributions that restrict unprivileged user namespaces, Electron needs a distribution-approved Chromium sandbox configuration. Keep the sandbox enabled for normal use.
