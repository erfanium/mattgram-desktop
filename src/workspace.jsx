import { MessageCircle, PanelLeftOpen } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ChannelIconPicker, isChannelDecoration } from './channel-icons.jsx';
import { Conversation } from './conversation.jsx';
import { useConversationActivity } from './conversation-activity.js';
import { DirectSearchAliases, loadDmAliases } from './dm-aliases.jsx';
import { GlobalSearch } from './global-search.jsx';
import { ReactionPicker, useReactionShortcuts } from './reactions.jsx';
import { Dialog, IconButton, Notice, channelName, rpc } from './shared.jsx';
import { Sidebar } from './sidebar.jsx';
import { TagResults } from './tag-results.jsx';
import { isDirect, useWorkspaceNavigation } from './workspace-navigation.js';
import { useCollection, useMessages } from './workspace-queries.js';

export function Workspace({ user, server, signOut, warning }) {
    const [notice, setNotice] = useState(warning);
    const [shortcutDialog, setShortcutDialog] = useState(null);
    const searchOpen = shortcutDialog === 'search';
    const closeShortcutDialog = () => setShortcutDialog(null);
    useEffect(() => {
        function shortcut(event) {
            if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey)
                return;
            const key = event.key.toLowerCase();
            const search = event.code === 'KeyP' || event.code === 'KeyF' || key === 'p' || key === 'f';
            const newDirect = event.code === 'KeyN' || key === 'n';
            if (!search && !newDirect)
                return;
            event.preventDefault();
            if (!event.repeat && !document.querySelector('dialog[open]'))
                setShortcutDialog(search ? 'search' : 'new-direct');
        }
        window.addEventListener('keydown', shortcut);
        return () => window.removeEventListener('keydown', shortcut);
    }, []);
    const [iconTarget, setIconTarget] = useState(null);
    const [aliasTarget, setAliasTarget] = useState(null);
    const aliasStorageKey = `mattermost:dm-aliases:${server}:${user.id}`;
    const [dmAliases, setDmAliases] = useState(() => loadDmAliases(aliasStorageKey));
    useEffect(() => {
        void rpc('syncDmAliases', [...loadDmAliases(aliasStorageKey)])
            .catch(() => setNotice('Couldn’t load your local search aliases.'));
    }, [aliasStorageKey]);
    const iconStorageKey = `mattermost:channel-icons:${server}:${user.id}`;
    const searchStorageKey = `mattermost:search-exclusions:${server}:${user.id}`;
    const [searchOverrides, setSearchOverrides] = useState(() => {
        try {
            const entries = JSON.parse(localStorage.getItem(searchStorageKey) ?? '[]');
            return entries.filter(entry => Array.isArray(entry) && entry.length === 2 &&
                typeof entry[0] === 'string' && entry[0].trim() && entry[0].length <= 100 &&
                typeof entry[1] === 'boolean').slice(0, 5000);
        } catch {
            return [];
        }
    });
    useEffect(() => {
        let active = true;
        void rpc('syncMessageIndexExclusions', searchOverrides).catch(() => {
            if (active)
                setNotice('Couldn’t apply your message indexing preferences.');
        });
        return () => { active = false; };
    }, [searchOverrides]);
    const [channelIcons, setChannelIcons] = useState(() => {
        try {
            return new Map(Object.entries(JSON.parse(localStorage.getItem(iconStorageKey) ?? '{}'))
                .filter(([, value]) => isChannelDecoration(value)));
        } catch {
            return new Map();
        }
    });
    const [drafts, setDrafts] = useState({});
    const [photoDrafts, setPhotoDrafts] = useState({});
    const [sending, setSending] = useState({});
    const pendingSends = useRef(new Set());
    const [newDirects, setNewDirects] = useState({});
    const [tagSearch, setTagSearch] = useState(null);
    const [reactionPost, setReactionPost] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleted, setDeleted] = useState(() => new Set());
    const [bookmarkRevision, setBookmarkRevision] = useState(0);
    const [followRevision, setFollowRevision] = useState(0);
    const savedOperation = useRef(new Set());
    const readThreads = useRef(new Map());
    const [previewRevisions, setPreviewRevisions] = useState({});
    const [messagesRevision, setMessagesRevision] = useState(0);
    const [threadRevision, setThreadRevision] = useState(0);
    const [pinRevision, setPinRevision] = useState(0);
    const teams = useCollection('teams');
    const navigation = useWorkspaceNavigation(teams.items, setNotice);
    const { activeTeam, channel, thread, selectedPost, anchor, sidebarVisible, sidebarTarget, updateThread } = navigation;
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const sidebarToggle = useRef(null);
    const focusSidebarToggle = useRef(false);
    useLayoutEffect(() => {
        if (focusSidebarToggle.current) {
            sidebarToggle.current?.focus();
            focusSidebarToggle.current = false;
        }
    }, [sidebarCollapsed]);
    function toggleSidebar() {
        focusSidebarToggle.current = true;
        setSidebarCollapsed(collapsed => !collapsed);
    }
    const activity = useConversationActivity(channel?.id, thread?.id,
        Boolean(shortcutDialog || aliasTarget || iconTarget || deleteTarget || reactionPost || tagSearch), target => {
            closeShortcutDialog();
            void navigation.openSearchResult(target);
        });
    const searchExcluded = searchOverrides.some(([id, excluded]) => id === channel?.id && excluded);
    const membershipKey = filter => [...activity.channels.values()].filter(filter).map(item => item.id).sort().join(':');
    const teamChannelsKey = membershipKey(item => item.teamId === activeTeam);
    const channels = useCollection('channels', activeTeam, teamChannelsKey);
    const directs = useCollection('directs', undefined, membershipKey(isDirect));
    const directItems = Object.values({ ...newDirects, ...Object.fromEntries(directs.items.map(item => [item.id, item])) });
    const dmPeople = new Map(directItems.filter(item => item.type === 'D' && item.peer).map(item => [item.id, item.peer]));
    const categories = useCollection('categories', activeTeam, teamChannelsKey);
    const bookmarkList = useCollection('bookmarks', undefined, bookmarkRevision);
    const threadList = useCollection('followedThreads', activeTeam, followRevision);
    const stillVisible = post => !deleted.has(post.id) && !deleted.has(post.rootId);
    const pinnedList = useCollection('pinnedPosts', channel?.id ?? null, pinRevision);
    const pinned = pinnedList.items.filter(stillVisible);
    const messages = useMessages(channel?.id, null, messagesRevision, anchor);
    const replies = useMessages(thread ? channel?.id : null, thread?.id, threadRevision);
    const bookmarks = { ...bookmarkList, items: bookmarkList.items.filter(stillVisible) };
    const threads = { ...threadList, items: threadList.items.filter(stillVisible) };
    const savedIds = new Set(bookmarks.items.map(post => post.id));
    const threadTeam = thread?.teamId ?? (channel?.team_id || activeTeam);
    const isFollowing = threadTeam === activeTeam
        ? threads.items.some(post => post.id === thread?.id) : Boolean(thread?.followed);
    const focusedReply = thread?.focusedReply;
    const { shortcuts: reactionShortcuts, rememberReaction } =
        useReactionShortcuts(server, user.id, messages.posts, replies.posts, focusedReply);
    const displayedReplies = focusedReply && replies.posts?.length && thread.id === focusedReply.rootId &&
        !replies.posts.some(post => post.id === focusedReply.id)
        ? { ...replies, posts: [...replies.posts, focusedReply].sort((left, right) =>
            left.id === thread.id ? -1 : right.id === thread.id ? 1 : left.created - right.created) }
        : replies;

    function openSavedPost(post, followed) {
        const knownChannel = [...channels.items, ...directItems].find(item => item.id === post.channelId);
        return navigation.openSavedPost(post, followed, knownChannel);
    }

    useEffect(() => {
        const root = thread?.id;
        const lastReply = replies.posts?.at(-1);
        if (!isFollowing || !threadTeam || !root || lastReply?.rootId !== root ||
            activity.threadThrough === undefined || activity.threadThrough < lastReply.created)
            return;
        const operation = `read:${threadTeam}:${root}`;
        const through = lastReply.created;
        if (savedOperation.current.has(operation) || through <= (readThreads.current.get(operation) ?? 0))
            return;
        savedOperation.current.add(operation);
        rpc('readThread', threadTeam, root, through).then(() => {
            readThreads.current.set(operation, through);
            setFollowRevision(value => value + 1);
        }).catch(error => setNotice(error.message)).finally(() => {
            savedOperation.current.delete(operation);
        });
    }, [thread?.id, threadTeam, isFollowing, activity.threadThrough, replies.posts, followRevision]);

    async function updateSaved(operation, id, args, refresh) {
        const key = `${operation}:${id}`;
        if (savedOperation.current.has(key))
            return;
        savedOperation.current.add(key);
        try {
            await rpc(operation, ...args);
            refresh();
        } catch (error) {
            setNotice(error.message);
        } finally {
            savedOperation.current.delete(key);
        }
    }

    const toggleBookmark = (post, save) => updateSaved('bookmark', post.id, [post.id, save],
        () => setBookmarkRevision(value => value + 1));
    const togglePin = (post, pin) => updateSaved('pinPost', post.id, [post.id, pin], () => {
        updateThread(current => current?.focusedReply?.id === post.id
            ? { ...current, focusedReply: { ...current.focusedReply, pinned: pin } } : current);
        setPinRevision(value => value + 1);
        setMessagesRevision(value => value + 1);
        setThreadRevision(value => value + 1);
    });
    const openPinned = post => post.rootId ? openSavedPost(post, false)
        : navigation.openSearchResult({ kind: 'message', id: post.id, channelId: post.channelId });
    const react = (id, emoji, add) => updateSaved('react', `${id}:${emoji}`, [id, emoji, add], () => {
        if (add)
            rememberReaction(id, emoji);
        updateThread(current => {
            const post = current?.focusedReply;
            if (post?.id !== id)
                return current;
            const reactions = (post.reactions ?? []).filter(item => item.emoji !== emoji || item.userId !== user.id);
            if (add)
                reactions.push({ emoji, userId: user.id });
            return { ...current, focusedReply: { ...post, reactions } };
        });
        setMessagesRevision(value => value + 1);
        setThreadRevision(value => value + 1);
    });
    const toggleFollow = () => updateSaved('followThread', thread.id, [threadTeam, thread.id, !isFollowing], () => {
        updateThread(current => current?.id === thread.id ? { ...current, followed: !isFollowing } : current);
        setFollowRevision(value => value + 1);
    });

    function refreshConversation(id, setRevision) {
        setRevision(value => value + 1);
        setPreviewRevisions(previous => ({ ...previous, [id]: (previous[id] || 0) + 1 }));
    }

    async function saveEdit(post, message) {
        const edited = await rpc('editPost', post.id, message);
        if (!edited)
            return;
        updateThread(current => current?.focusedReply?.id === post.id
            ? { ...current, focusedReply: { ...current.focusedReply, ...edited } } : current);
        refreshConversation(post.channelId, setMessagesRevision);
        setThreadRevision(value => value + 1);
        setBookmarkRevision(value => value + 1);
        setFollowRevision(value => value + 1);
    }

    async function confirmDelete() {
        const { post, channelId, busy } = deleteTarget;
        const operation = `delete:${post.id}`;
        if (busy || savedOperation.current.has(operation))
            return;
        savedOperation.current.add(operation);
        setDeleteTarget(target => ({ ...target, busy: true, error: '' }));
        try {
            await rpc('deletePost', post.id);
            setDeleted(previous => new Set(previous).add(post.id));
            navigation.forgetPost(post.id);
            refreshConversation(channelId, setMessagesRevision);
            setThreadRevision(value => value + 1);
            setBookmarkRevision(value => value + 1);
            setFollowRevision(value => value + 1);
            setDeleteTarget(null);
        } catch (error) {
            setDeleteTarget(target => ({ ...target, busy: false, error: error.message }));
        } finally {
            savedOperation.current.delete(operation);
        }
    }

    function saveChannelIcon(value) {
        if (value !== null && !isChannelDecoration(value))
            return;
        const next = new Map(channelIcons);
        if (value === null)
            next.delete(iconTarget.id);
        else
            next.set(iconTarget.id, value);
        try {
            localStorage.setItem(iconStorageKey, JSON.stringify(Object.fromEntries(next)));
            setChannelIcons(next);
            setIconTarget(null);
        } catch {
            setNotice('Couldn’t save the channel icon on this device.');
            setIconTarget(null);
        }
    }

    async function saveAliases(labels) {
        const next = new Map(dmAliases);
        if (labels.length)
            next.set(aliasTarget.id, labels);
        else
            next.delete(aliasTarget.id);
        const entries = [...next];
        localStorage.setItem(aliasStorageKey, JSON.stringify(entries));
        setDmAliases(next);
        await rpc('syncDmAliases', entries);
        setAliasTarget(null);
    }

    function toggleSearchExclusion() {
        const overrides = new Map(searchOverrides);
        if (searchExcluded)
            overrides.delete(channel.id);
        else
            overrides.set(channel.id, true);
        const next = [...overrides];
        try {
            localStorage.setItem(searchStorageKey, JSON.stringify(next));
            setSearchOverrides(next);
        } catch {
            setNotice('Couldn’t save your search preference on this device.');
        }
    }

    const draftKey = root => root ? `thread:${root}` : `channel:${channel.id}`;
    const props = root => ({
        channel, user, savedIds, toggleBookmark, togglePin, react, reactionShortcuts, pickReaction: setReactionPost,
        icon: channelIcons.get(channel.id), editIcon: setIconTarget, editAliases: setAliasTarget,
        reportLatest: activity.reportLatest, saveEdit,
        requestDelete: post => setDeleteTarget({ post, channelId: channel.id }),
        mentionTeam: isDirect(channel) ? null : channel.team_id || activeTeam,
        onTag: (channel.team_id || activeTeam) && (tag => setTagSearch({ tag, team: channel.team_id || activeTeam })),
        draft: drafts[draftKey(root)] || '',
        photos: photoDrafts[draftKey(root)] ?? [],
        sending: Boolean(sending[draftKey(root)]),
        setDraft: draft => setDrafts(previous => ({ ...previous, [draftKey(root)]: draft })),
        setPhotos: photos => setPhotoDrafts(previous => ({ ...previous, [draftKey(root)]: photos })),
        send: async (message, photos) => {
            const key = draftKey(root);
            const request = navigation.currentNavigation();
            if (pendingSends.current.has(key))
                return;
            pendingSends.current.add(key);
            setSending(previous => ({ ...previous, [key]: true }));
            try {
                const files = await Promise.all(photos.map(async ({ file }) => ({
                    name: file.name, type: file.type, bytes: await file.arrayBuffer(),
                })));
                await rpc('send', channel.id, message, root, files);
                if (!root && anchor)
                    navigation.jumpToLatest(request);
                setDrafts(previous => previous[key] === message ? { ...previous, [key]: '' } : previous);
                setPhotoDrafts(previous => {
                    if (previous[key] !== photos)
                        return previous;
                    const next = { ...previous };
                    delete next[key];
                    return next;
                });
                if (root) {
                    setMessagesRevision(value => value + 1);
                    setFollowRevision(value => value + 1);
                }
            } finally {
                pendingSends.current.delete(key);
                setSending(previous => ({ ...previous, [key]: false }));
            }
        },
    });

    return <div className="workspace flex h-full min-h-0 flex-col">
        {searchOpen && <GlobalSearch onClose={closeShortcutDialog} dmPeople={dmPeople} user={user} onOpen={result => {
            closeShortcutDialog();
            return navigation.openSearchResult(result);
        }} />}
        {shortcutDialog === 'new-direct' && <NewDirectDialog onClose={closeShortcutDialog} onOpen={direct => {
            setNewDirects(previous => ({ ...previous, [direct.id]: direct }));
            navigation.selectChannel(direct);
            closeShortcutDialog();
        }} />}
        {aliasTarget && <DirectSearchAliases channel={aliasTarget} aliases={dmAliases.get(aliasTarget.id) ?? []}
            onClose={() => setAliasTarget(null)} onSave={saveAliases} />}
        {iconTarget && <ChannelIconPicker channel={iconTarget} value={channelIcons.get(iconTarget.id)}
            onPick={saveChannelIcon} onClose={() => setIconTarget(null)} />}
        {deleteTarget && <Dialog label="Delete message?" busy={deleteTarget.busy} onClose={() => setDeleteTarget(null)}>
            <p>This removes the message for everyone.{!deleteTarget.post.rootId && ' Any replies in its thread will also be removed.'}</p>
            {deleteTarget.error && <Notice>{deleteTarget.error}</Notice>}
            <div className="delete-dialog-actions">
                <button type="button" autoFocus className="delete-cancel" disabled={deleteTarget.busy}
                    onClick={() => setDeleteTarget(null)}>Cancel</button>
                <button type="button" className="primary delete-confirm" disabled={deleteTarget.busy}
                    onClick={confirmDelete}>{deleteTarget.busy ? 'Deleting…' : 'Delete message'}</button>
            </div>
        </Dialog>}
        {reactionPost && <ReactionPicker onClose={() => setReactionPost(null)} onPick={emoji => {
            setReactionPost(null);
            if (!reactionPost.reactions?.some(item => item.emoji === emoji && item.userId === user.id))
                void react(reactionPost.id, emoji, true);
        }} />}
        {tagSearch && <TagResults {...tagSearch}
            channels={new Map([...channels.items, ...directs.items].map(item => [item.id, channelName(item)]))}
            onClose={() => setTagSearch(null)} onOpen={post => {
                setTagSearch(null);
                void openSavedPost(post, false);
            }} />}
        {notice && <Notice onDismiss={() => setNotice('')}>{notice}</Notice>}
        <div className={`messenger min-h-0 flex-1${thread ? ' has-thread' : ''}${sidebarVisible ? ' show-sidebar' : ''}${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
            <Sidebar user={user} channel={channel} selectChannel={navigation.selectChannel} selectedPost={selectedPost ?? thread?.id}
                openPost={openSavedPost} target={sidebarTarget} icons={channelIcons} editIcon={setIconTarget}
                toggleRef={sidebarCollapsed ? null : sidebarToggle}
                closeSidebar={toggleSidebar}
                openFilePost={post => navigation.openSearchResult({ ...post, kind: 'message' }, 'files')}
                signOut={() => void signOut().catch(error => setNotice(error.message))}
                state={{
                    team: activeTeam, teams, setTeam: navigation.selectTeam, channels, categories, bookmarks, threads,
                    previewRevisions, deleted, activity, sortStorageKey: `mattermost:channel-sort:${server}:${user.id}`,
                    directs: { ...directs, items: directItems },
                }} />
            {channel ? <Conversation key={channel.id} {...props(null)} autoFocus={!sidebarVisible && !thread}
                pinned={pinned} openPinned={openPinned}
                searchExcluded={searchExcluded} toggleSearchExclusion={toggleSearchExclusion}
                snapshot={{ ...messages, posts: deleted.size ? messages.posts?.filter(stillVisible) : messages.posts }}
                selectedPost={anchor ? selectedPost : null}
                latest={anchor && navigation.jumpToLatest}
                refresh={() => refreshConversation(channel.id, setMessagesRevision)} openThread={navigation.openThread}
                goBack={navigation.showSidebar} /> :
                <section className="chat channel-panel empty-chat">
                    <span className="empty-icon"><MessageCircle size={32} /></span>
                    <h1>Pick a conversation</h1>
                    <p>Open a channel or direct message to start chatting.</p>
                </section>}
            {thread && <Conversation key={thread.id} {...props(thread.id)} root={thread.id} autoFocus={!sidebarVisible}
                snapshot={{ ...displayedReplies, posts: deleted.size ? displayedReplies.posts?.filter(stillVisible) : displayedReplies.posts }}
                selectedPost={selectedPost} follow={threadTeam ? { active: isFollowing, toggle: toggleFollow } : null}
                refresh={() => refreshConversation(channel.id, setThreadRevision)} closeThread={navigation.closeThread} />}
            {sidebarCollapsed && <IconButton ref={sidebarToggle} icon={PanelLeftOpen} label="Open sidebar"
                className="sidebar-toggle sidebar-reopen" aria-controls="conversation-sidebar" aria-expanded={false}
                onClick={toggleSidebar} />}
        </div>
    </div>;
}

function NewDirectDialog({ onClose, onOpen }) {
    const [username, setUsername] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const input = useRef(null);
    const target = username.trim().replace(/^@/, '');
    useLayoutEffect(() => { input.current.focus(); }, []);

    async function submit(event) {
        event.preventDefault();
        if (busy || !target)
            return;
        setError('');
        setBusy(true);
        try {
            onOpen(await rpc('startDirect', target));
        } catch (error) {
            setError(error.message);
            setBusy(false);
        }
    }

    return <Dialog label="New direct message" busy={busy} onClose={onClose}>
        <form className="direct-form" onSubmit={submit}>
            <input ref={input} aria-label="Mattermost username" placeholder="@username" value={username}
                onChange={event => setUsername(event.target.value)} disabled={busy} required />
            <button type="submit" className="primary" disabled={busy || !target}>{busy ? 'Opening…' : 'Open'}</button>
            {error && <Notice>{error}</Notice>}
        </form>
    </Dialog>;
}
