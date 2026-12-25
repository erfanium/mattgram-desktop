import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, clipboard, ipcMain, net, Notification, shell } from 'electron';

import { Mattermost } from './api.js';
import { ConversationActivity } from './conversation-activity.js';
import { Downloads } from './downloads.js';
import { isPhoto, MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_SIZE_ERROR } from './photo-attachments.js';
import { attachmentSummary, postAttachments } from './post-attachments.js';
import { clearSearchCache, LocalSearch } from './search.js';
import { clearSession, loadSession, saveSession } from './session.js';

const entry = fileURLToPath(new URL('../dist/index.html', import.meta.url));
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const icon = fileURLToPath(new URL('../desktop/mattgram.png', import.meta.url));
const entryUrl = pathToFileURL(entry).href;
app.setName('Mattgram');
if (process.platform === 'linux')
    app.setDesktopName('mattgram.desktop');

let window;
let client;
let user;
let localSearch;
let activity;
let authPending = false;
const notifications = new Map();
const profiles = new Map();
const images = new Map();
const downloads = new Downloads(join(app.getPath('home'), 'Downloads', 'mattgram'));
const fetchApi = (url, options) => net.fetch(url, { ...options, bypassCustomProtocolHandlers: true });

function text(value, label, limit = 12000) {
    if (typeof value !== 'string' || !value.trim() || value.length > limit)
        throw new Error(`Enter a valid ${label}.`);
    return value;
}

function publicUser(profile) {
    const { id, username, first_name, last_name } = profile;
    return { id, username, imageVersion: Number.isSafeInteger(profile.last_picture_update) ? profile.last_picture_update : 0,
        name: [first_name, last_name].filter(Boolean).join(' ') || username };
}

function enter(api, profile, searchSession) {
    client = api;
    user = publicUser(profile);
    profiles.set(user.id, user);
    localSearch = new LocalSearch(app.getPath('userData'), searchSession, api, () => searchDirectory(api, profile.id));
    activity = new ConversationActivity(api, user.id, snapshot => {
        const total = snapshot.channels.reduce((sum, item) => sum + Math.max(item.unread, item.mentions), 0);
        app.setBadgeCount(total);
        window?.webContents.send('mattermost:activityChanged', snapshot);
    }, (channel, posts) => notifyMessages(api, channel, posts));
    return user;
}

async function withAuthLock(operation) {
    if (authPending)
        throw new Error('A session operation is already in progress.');
    authPending = true;
    try {
        return await operation();
    } finally {
        authPending = false;
    }
}

async function cacheProfiles(api, ids) {
    const search = localSearch;
    const missing = [...new Set(ids)].filter(id => id && !profiles.has(id));
    for (let start = 0; start < missing.length; start += 50) {
        const loaded = await api.users(missing.slice(start, start + 50)).catch(() => []);
        if (api !== client)
            return;
        const people = loaded.map(publicUser);
        for (const profile of people)
            profiles.set(profile.id, profile);
        if (people.length)
            void search?.profiles(people).catch(() => {});
    }
}

function restoreCachedProfiles(posts) {
    for (const { profile } of posts) {
        if (profile && !profiles.has(profile.id))
            profiles.set(profile.id, profile);
    }
}

function namedDirect(channel) {
    const recipient = channel.name?.split('__').find(id => id !== user.id);
    const peer = channel.type === 'D' ? profiles.get(recipient || user.id) : undefined;
    const name = channel.type === 'G' ? channel.display_name || 'Group message'
        : recipient ? peer?.name || 'Direct message' : 'Message to yourself';
    return { ...channel, display_name: name, peer };
}

async function notifyMessages(api, channel, posts) {
    if (!Notification.isSupported() || api !== client || !window)
        return;
    if (channel.type === 'D')
        await cacheProfiles(api, channel.name?.split('__') ?? []);
    if (api !== client || !window)
        return;
    const view = window.isFocused() ? activity.view : null;
    const incoming = posts.filter(post => post.root_id
        ? view?.conversationId !== channel.id || view?.rootId !== post.root_id
        : view?.channelId !== channel.id);
    if (!incoming.length)
        return;
    const post = incoming.reduce((latest, item) => item.create_at > latest.create_at ? item : latest);
    const title = ['D', 'G'].includes(channel.type) ? namedDirect(channel).display_name
        : channel.display_name || channel.name;
    const preview = postPreview(post);
    const message = preview.message.replace(/\s+/gu, ' ').trim().slice(0, 220) ||
        (preview.hasAttachment ? 'Attachment' : 'New message');
    const body = incoming.length > 1 ? `${incoming.length} new messages · ${message}` : message;
    const notification = new Notification({ title, body, icon });
    notifications.get(channel.id)?.close();
    notifications.set(channel.id, notification);
    const remove = () => {
        if (notifications.get(channel.id) === notification)
            notifications.delete(channel.id);
    };
    notification.on('close', remove);
    notification.on('failed', remove);
    notification.on('click', () => {
        remove();
        if (api !== client || !window)
            return;
        if (window.isMinimized())
            window.restore();
        window.focus();
        window.webContents.send('mattermost:openConversation', {
            kind: post.root_id ? 'message' : 'channel', channelId: channel.id, id: post.id, rootId: post.root_id || null,
        });
    });
    notification.show();
}

async function searchDirectory(api, userId) {
    const [teams, joined] = await Promise.all([api.teams(), api.joinedChannels()]);
    if (api !== client)
        throw new Error('You are no longer signed in.');
    await cacheProfiles(api, joined.filter(channel => channel.type === 'D')
        .flatMap(channel => channel.name?.split('__') ?? []));
    if (api !== client)
        throw new Error('You are no longer signed in.');
    const teamNames = new Map(teams.map(team => [team.id, team.display_name]));
    const channels = joined.map(channel => {
        const direct = ['D', 'G'].includes(channel.type) ? namedDirect(channel) : null;
        return {
            id: channel.id, kind: 'channel', teamId: channel.team_id || '',
            title: direct?.display_name || channel.display_name || channel.name,
            names: direct ? direct.peer?.username || '' : channel.name || '',
            isDirect: channel.type === 'D',
            detail: direct ? (channel.type === 'G' ? 'Group message' : direct.peer?.username
                ? `Direct message · @${direct.peer.username}` : 'Direct message')
                : [teamNames.get(channel.team_id), channel.purpose, channel.header].filter(Boolean).join(' · '),
            activity: channel.last_post_at || 0,
        };
    });
    const channelIds = new Set(channels.filter(channel => channel.teamId).map(channel => channel.id));
    const categories = [];
    const categoryTeams = [];
    for (const team of teams) {
        if (api !== client)
            throw new Error('You are no longer signed in.');
        const listing = await api.categories(userId, team.id).catch(() => null);
        if (!listing)
            continue;
        categoryTeams.push(team.id);
        for (const category of listing.categories ?? []) {
            if (!category.channel_ids?.some(id => channelIds.has(id)))
                continue;
            categories.push({ id: category.id, kind: 'category', teamId: team.id, title: category.display_name,
                names: '', detail: team.display_name, activity: 0 });
        }
    }
    return { channels, categories, teams: [...teamNames.keys()], categoryTeams };
}

function cachePostProfiles(api, posts, reactions = posts.map(post => post.metadata?.reactions ?? [])) {
    return cacheProfiles(api, [...posts.map(post => post.user_id), ...reactions.flat().map(reaction => reaction.user_id)]);
}

function publicPost(post, reactions = post.metadata?.reactions ?? []) {
    return {
        id: post.id, channelId: post.channel_id, rootId: post.root_id || null, message: post.message,
        pinned: Boolean(post.is_pinned),
        created: post.create_at, edited: post.edit_at || 0, replyCount: post.reply_count || 0, hasFiles: Boolean(post.file_ids?.length),
        photos: (post.metadata?.files ?? []).filter(file => file.has_preview_image && post.file_ids?.includes(file.id))
            .map(file => ({ id: file.id, name: file.name, width: file.width, height: file.height })),
        fileCount: post.file_ids?.length ?? 0,
        documents: (post.metadata?.files ?? []).filter(file => !file.has_preview_image && post.file_ids?.includes(file.id))
            .map(file => ({ id: file.id, name: file.name, size: file.size, extension: file.extension })),
        attachments: postAttachments(post),
        author: profiles.get(post.user_id) ?? { id: post.user_id, name: 'Unknown user' },
        reactions: reactions.map(reaction => ({
            userId: reaction.user_id, emoji: reaction.emoji_name, name: profiles.get(reaction.user_id)?.name,
        })),
    };
}

function postPreview(post) {
    return {
        id: post.id, rootId: post.root_id || null, created: post.create_at, userId: post.user_id,
        message: post.message || attachmentSummary(postAttachments(post)),
        hasAttachment: Boolean(post.file_ids?.length || post.props?.attachments?.length),
    };
}

async function availablePost(api, search, channel, id) {
    const post = await api.post(id).catch(error => {
        if (error.status === 404)
            void search.delete(id).catch(() => {});
        if (error.status === 403)
            search.refresh();
        throw error;
    });
    if (post.delete_at)
        void search.delete(id).catch(() => {});
    if (post.channel_id !== channel || post.delete_at)
        throw new Error('This message is no longer available.');
    return post;
}

function cachedImage(key, load) {
    if (images.has(key)) {
        const image = images.get(key);
        images.delete(key);
        images.set(key, image);
        return image;
    }
    const image = load().catch(() => null);
    images.set(key, image);
    if (images.size > 160)
        images.delete(images.keys().next().value);
    return image;
}

function emojiName(value) {
    if (!/^[a-zA-Z0-9_+-]{1,64}$/.test(text(value, 'emoji', 64)))
        throw new Error('Enter a valid emoji.');
    return value;
}

async function withDownloadedFile(id, action) {
    const api = client;
    const file = text(id, 'file', 100);
    const path = await downloads.path(api, user.id, file);
    if (api !== client)
        throw new Error('You are no longer signed in.');
    if (!path) {
        window?.webContents.send('mattermost:fileDownloadChanged', { id: file, downloaded: false });
        throw new Error('The downloaded file is missing.');
    }
    return action(path);
}

const handlers = {
    restore: () => withAuthLock(async () => {
        if (client)
            return { user, server: client.server };
        const session = await loadSession();
        if (!session)
            return null;
        try {
            const api = new Mattermost(fetchApi, session.server, session.token);
            const profile = await api.currentUser();
            return { user: enter(api, profile, session), server: session.server };
        } catch (error) {
            if (error.status !== 401)
                throw error;
            await Promise.allSettled([clearSession(), clearSearchCache(app.getPath('userData'), session)]);
            return { server: session.server, warning: 'Your session expired. Sign in again.' };
        }
    }),
    signIn: (server, login, password, remember) => withAuthLock(async () => {
        if (client)
            throw new Error('Sign out before switching accounts.');
        const api = new Mattermost(fetchApi, text(server, 'server URL', 2048));
        const result = await api.signIn(text(login, 'username', 254), text(password, 'password', 4096));
        let warning;
        let searchSession;
        try {
            await clearSession();
            if (remember === true) {
                await saveSession(result.session);
                searchSession = result.session;
            }
        } catch {
            warning = 'Signed in, but the desktop keyring could not update the saved session.';
        }
        return { user: enter(api, result.user, searchSession), server: result.session.server, warning };
    }),
    signOut: () => withAuthLock(async () => {
        const api = client;
        const search = localSearch;
        client = user = null;
        localSearch = null;
        activity?.stop();
        activity = null;
        for (const notification of notifications.values())
            notification.close();
        notifications.clear();
        app.setBadgeCount(0);
        profiles.clear();
        images.clear();
        const [stored, remote, index] = await Promise.allSettled([clearSession(), api?.signOut(), search?.close()]);
        if (index.status === 'rejected')
            return { warning: 'Signed out, but the local search index could not be removed.' };
        if (stored.status === 'rejected' || remote.status === 'rejected')
            return { warning: 'Signed out locally, but the saved session or server session could not be cleared.' };
        return null;
    }),
    teams: () => client.teams(),
    globalSearch: (query, revision) => {
        if (query !== null && (typeof query !== 'string' || query.length > 240))
            throw new Error('Enter a shorter search query.');
        return localSearch.search(query, revision);
    },
    filePosts: async limit => {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit >= Number.MAX_SAFE_INTEGER)
            throw new Error('Invalid file list size.');
        const api = client;
        const { posts, ...status } = await localSearch.files(limit);
        if (api !== client)
            throw new Error('You are no longer signed in.');
        restoreCachedProfiles(posts);
        await cacheProfiles(api, posts.map(post => post.authorId));
        if (api !== client)
            throw new Error('You are no longer signed in.');
        return { ...status, posts: posts.map(({ authorId, profile, ...post }) => ({
            ...post, author: profiles.get(authorId) ?? { id: authorId, name: 'Unknown sender' },
        })) };
    },
    syncMessageIndexExclusions: entries => {
        if (!Array.isArray(entries) || entries.length > 5000)
            throw new Error('Invalid search preferences.');
        return localSearch.messageIndexExclusions(entries.map(entry => {
            if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[1] !== 'boolean')
                throw new Error('Invalid search preferences.');
            return [text(entry[0], 'conversation', 100), entry[1]];
        }));
    },
    reindexSearch: () => localSearch.reindex(),
    searchContext: async (id, resolveProfiles) => {
        const api = client;
        const posts = await localSearch.context(text(id, 'post', 100));
        if (client !== api)
            throw new Error('You are no longer signed in.');
        if (!posts)
            return null;
        restoreCachedProfiles(posts);
        if (resolveProfiles === true)
            await cacheProfiles(api, posts.map(post => post.authorId));
        if (client !== api)
            throw new Error('You are no longer signed in.');
        return posts.map(({ id, message, authorId, created, attachments }) => {
            const profile = profiles.get(authorId);
            return { id, message, created, attachments, author: profile ?? { id: authorId, name: 'Unknown sender' },
                needsProfile: Boolean(authorId && !profile) };
        });
    },
    syncDmAliases: entries => {
        if (!Array.isArray(entries) || entries.length > 5000)
            throw new Error('Invalid direct message aliases.');
        return localSearch.dmAliases(entries.map(entry => {
            if (!Array.isArray(entry) || entry.length !== 2 || !Array.isArray(entry[1]) || entry[1].length > 12)
                throw new Error('Invalid direct message aliases.');
            return [text(entry[0], 'conversation', 100), entry[1].map(value => text(value, 'alias', 80))];
        }));
    },
    channels: team => client.channels(text(team, 'team', 100)),
    activity: () => activity.snapshot,
    conversationView: (channel, root, atLatest) => {
        activity.view = channel ? {
            conversationId: text(channel, 'channel', 100),
            channelId: atLatest === true ? channel : null,
            rootId: root ? text(root, 'thread', 100) : null,
        } : null;
    },
    readChannel: async (channel, through) => {
        const id = text(channel, 'channel', 100);
        if (!window?.isFocused() || !Number.isSafeInteger(through) || through < 0)
            return;
        await activity.read(id, through);
    },
    categories: async team => {
        const data = await client.categories(user.id, text(team, 'team', 100));
        const categories = data.categories ?? [];
        const byId = new Map(categories.map(category => [category.id, category]));
        const order = [...new Set([...(data.order ?? []), ...byId.keys()])];
        return order.map(id => byId.get(id)).filter(Boolean).map(category => ({
            id: category.id, name: category.display_name, collapsed: category.collapsed,
            channels: category.channel_ids ?? [],
        }));
    },
    channel: async id => {
        const api = client;
        const channel = await api.channel(text(id, 'channel', 100));
        if (channel.type === 'D')
            await cacheProfiles(api, channel.name?.split('__') ?? []);
        if (api !== client)
            throw new Error('You are no longer signed in.');
        return ['D', 'G'].includes(channel.type) ? namedDirect(channel) : channel;
    },
    bookmarks: async () => {
        const api = client;
        const posts = await api.bookmarks(user.id);
        await cachePostProfiles(api, posts);
        return api === client ? posts.map(post => publicPost(post)) : [];
    },
    bookmark: (id, saved) => client.bookmark(user.id, text(id, 'post', 100), saved === true),
    pinnedPosts: async channel => {
        const api = client;
        const posts = await api.pinnedPosts(text(channel, 'channel', 100));
        await cachePostProfiles(api, posts);
        return api === client ? posts.map(post => publicPost(post)) : [];
    },
    pinPost: (id, pinned) => client.pinPost(text(id, 'post', 100), pinned === true),
    followedThreads: async team => {
        const api = client;
        const threads = await api.followedThreads(user.id, text(team, 'team', 100));
        await cachePostProfiles(api, threads.map(thread => thread.post));
        return api === client ? threads.map(thread => ({
            ...publicPost(thread.post), replyCount: thread.reply_count, lastReply: thread.last_reply_at,
            unread: thread.unread_replies, mentions: thread.unread_mentions,
        })) : [];
    },
    followThread: (team, root, following) => client.followThread(user.id,
        text(team, 'team', 100), text(root, 'thread', 100), following === true),
    readThread: (team, root, lastReply) => {
        if (!Number.isSafeInteger(lastReply) || lastReply <= 0 || lastReply === Number.MAX_SAFE_INTEGER)
            throw new Error('Invalid thread activity time.');
        return client.readThread(user.id, text(team, 'team', 100), text(root, 'thread', 100), lastReply);
    },
    directs: async () => {
        const api = client;
        const channels = await api.directChannels();
        await cacheProfiles(api, channels.filter(channel => channel.type === 'D')
            .flatMap(channel => channel.name?.split('__') ?? []));
        if (api !== client)
            return [];
        return channels.map(namedDirect);
    },
    startDirect: async username => {
        const api = client;
        const currentUser = user;
        const profile = await api.userByName(text(username, 'username', 100));
        const channel = await api.directChannel(currentUser.id, profile.id);
        if (api !== client)
            throw new Error('You are no longer signed in.');
        profiles.set(profile.id, publicUser(profile));
        localSearch.refresh();
        return namedDirect(channel);
    },
    profileImage: async id => {
        const api = client;
        const profile = profiles.get(text(id, 'user', 100));
        if (!profile)
            return null;
        const image = await cachedImage(`profile:${id}:${profile.imageVersion}`,
            () => api.profileImage(id, profile.imageVersion));
        return api === client ? image : null;
    },
    emojiImage: async value => {
        const api = client;
        const name = emojiName(value);
        const image = await cachedImage(`emoji:${name}`, () => api.emojiImage(name));
        return api === client ? image : null;
    },
    customEmoji: term => client.customEmoji(term === '' ? term : text(term, 'emoji search', 64)),
    react: (id, emoji, add) => client.react(user.id, text(id, 'post', 100), emojiName(emoji), add === true),
    mentionUsers: async (channel, team, query) => {
        const api = client;
        const { members, others } = await api.mentionUsers(text(channel, 'channel', 100),
            team ? text(team, 'team', 100) : null, query === '' ? query : text(query, 'mention', 100));
        if (api !== client)
            return [];
        const people = new Map();
        for (const [inChannel, results] of [[true, members], [false, others]]) {
            for (const profile of results) {
                if (!profile.username || profile.delete_at || people.has(profile.id))
                    continue;
                const person = publicUser(profile);
                if (!profiles.has(person.id))
                    profiles.set(person.id, person);
                people.set(person.id, { ...person, inChannel });
            }
        }
        return [...people.values()];
    },
    latestPost: async channel => {
        const api = client;
        const post = await api.latestPost(text(channel, 'channel', 100));
        return api === client && post ? postPreview(post) : null;
    },
    searchTag: async (team, tag) => {
        const api = client;
        const posts = await api.searchTag(text(team, 'team', 100), text(tag, 'tag', 256));
        await cachePostProfiles(api, posts);
        return api === client ? posts.map(post => publicPost(post)) : [];
    },
    searchPost: async (channel, postId) => {
        const api = client;
        const search = localSearch;
        const post = await availablePost(api, search, text(channel, 'channel', 100), text(postId, 'post', 100));
        await cachePostProfiles(api, [post]);
        if (api !== client)
            throw new Error('You are no longer signed in.');
        void search.posts([post]).catch(() => {});
        return publicPost(post);
    },
    messages: async (channel, root, anchor, background) => {
        const api = client;
        const search = localSearch;
        const id = text(channel, 'channel', 100);
        let posts;
        if (root) {
            posts = await api.thread(text(root, 'thread', 100));
        } else if (anchor) {
            const post = await availablePost(api, search, id, text(anchor, 'post', 100));
            if (post.root_id)
                throw new Error('This message is no longer available.');
            posts = await api.postsAround(id, post);
        } else {
            posts = await api.posts(id);
        }
        const reactions = await Promise.all(posts.map(post => post.metadata?.reactions ??
            (post.has_reactions ? api.reactions(post.id).catch(() => []) : [])));
        await cachePostProfiles(api, posts, reactions);
        if (api !== client)
            return [];
        const indexing = root || anchor || background === true ? search.posts(posts) : search.openConversation(id, posts);
        await indexing.catch(() => {});
        return posts.map((post, index) => publicPost(post, reactions[index]));
    },
    photoPreview: id => {
        const file = text(id, 'file', 100);
        return cachedImage(`file:${file}`, () => client.photoPreview(file));
    },
    photoOriginal: async id => {
        const api = client;
        const image = await api.photoOriginal(text(id, 'file', 100));
        if (!image || api !== client)
            throw new Error('The original photo is unavailable.');
        return { type: image.type, bytes: image.bytes };
    },
    fileDownloaded: async id => {
        const api = client;
        const path = await downloads.path(api, user.id, text(id, 'file', 100));
        return api === client && Boolean(path);
    },
    saveFile: async id => {
        const api = client;
        const file = text(id, 'file', 100);
        await downloads.save(api, user.id, file);
        if (api === client)
            window?.webContents.send('mattermost:fileDownloadChanged', { id: file, downloaded: true });
    },
    openDownloadedFile: id => withDownloadedFile(id, async path => {
        const error = await shell.openPath(path);
        if (error)
            throw new Error(error);
    }),
    copyFilePath: id => withDownloadedFile(id, path => clipboard.writeText(path)),
    send: async (channel, message, root, photos = []) => {
        const api = client;
        const search = localSearch;
        const channelId = text(channel, 'channel', 100);
        const rootId = root ? text(root, 'thread', 100) : undefined;
        if (!Array.isArray(photos) || photos.length > MAX_PHOTOS)
            throw new Error(`Attach up to ${MAX_PHOTOS} photos per message.`);
        const content = photos.length && typeof message === 'string' && !message.trim() && message.length <= 12000
            ? '' : text(message, 'message');
        let total = 0;
        for (const photo of photos) {
            const { name, type, bytes } = photo ?? {};
            if (typeof name !== 'string' || !name.trim() || /[/\\\u0000-\u001f]/u.test(name) ||
                typeof type !== 'string' || !isPhoto(name, type) || !(bytes instanceof ArrayBuffer) || !bytes.byteLength)
                throw new Error('Only non-empty image files can be attached.');
            total += bytes.byteLength;
            if (total > MAX_PHOTO_BYTES)
                throw new Error(PHOTO_SIZE_ERROR);
        }
        const fileIds = photos.length ? await api.uploadPhotos(channelId, photos) : [];
        if (api !== client)
            throw new Error('You are no longer signed in.');
        const post = await api.send(channelId, content, rootId, fileIds);
        await search.posts([post]).catch(() => {});
    },
    editPost: async (id, message) => {
        const api = client;
        const search = localSearch;
        const post = await api.editPost(text(id, 'post', 100), text(message, 'message'));
        await search.posts([post]).catch(() => {});
        return api === client ? { message: post.message, edited: post.edit_at || 0 } : null;
    },
    deletePost: async id => {
        const search = localSearch;
        await client.deletePost(text(id, 'post', 100));
        await search.delete(id).catch(() => {});
    },
    copyMessage: value => {
        if (typeof value !== 'string' || !value.trim())
            throw new Error('This message has no text to copy.');
        clipboard.writeText(value);
    },
    openLink: async target => {
        const url = new URL(text(target, 'link', 8192));
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
            throw new Error('Unsupported link.');
        await shell.openExternal(url.href);
    },
};

const publicOperations = new Set(['restore', 'signIn', 'signOut', 'openLink']);
for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(`mattermost:${name}`, async (event, ...args) => {
        if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame ||
            event.senderFrame?.url !== entryUrl)
            return { error: 'Unrecognized request.' };
        if (!client && !publicOperations.has(name))
            return { error: 'Sign in to Mattermost first.' };
        try {
            return { data: await handler(...args) };
        } catch (error) {
            return { error: error.message, status: error.status };
        }
    });
}

function createWindow() {
    window = new BrowserWindow({
        title: 'Mattgram',
        icon,
        width: 1280, height: 820, minWidth: 420, minHeight: 500,
        frame: false,
        backgroundColor: '#000',
        webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    if (process.platform === 'linux')
        window.maximize();
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown' || input.key !== 'F11')
            return;
        event.preventDefault();
        if (input.isAutoRepeat)
            return;
        if (window.isMaximized())
            window.unmaximize();
        else
            window.maximize();
    });
    window.on('closed', () => {
        window = null;
        if (activity)
            activity.view = null;
    });
    void window.loadFile(entry);
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (window?.isMinimized())
            window.restore();
        window?.focus();
    });
    app.whenReady().then(() => {
        createWindow();
        app.on('activate', () => { if (!window) createWindow(); });
    });
    app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
