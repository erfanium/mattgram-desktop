import { Bookmark, ChevronDown, ClockArrowDown, FolderClock, FolderOpen, LogOut, MessageCircle, MessageSquare, PanelLeftClose, Users } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { ConversationAvatar } from './conversation-avatar.jsx';
import { replaceStandardEmoji } from './emoji.jsx';
import { relativeDate } from './relative-date.js';
import { Avatar, IconButton, Notice, channelName, rpc } from './shared.jsx';
import { ChannelGroups, FilesList, SavedList } from './sidebar-lists.jsx';

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const alphabetically = (left, right) => channelName(left).localeCompare(channelName(right));
const recentFirst = (left, right) => (right.last_post_at || 0) - (left.last_post_at || 0) || alphabetically(left, right);
const unreadCount = item => Math.max(item.unread ?? 0, item.mentions ?? 0);
const countLabel = count => count > 99 ? '99+' : count;
const sidebarTabs = [
    ['chats', 'Chats', MessageCircle],
    ['bookmarks', 'Bookmarks', Bookmark],
    ['threads', 'Threads', MessageSquare],
    ['files', 'Files', FolderOpen],
];
const sortOptions = [
    { id: 'recent', label: 'Last message', icon: ClockArrowDown },
    { id: 'category-recent', label: 'Category · Last message', icon: FolderClock },
];

function savedSort(key) {
    try {
        const value = localStorage.getItem(key);
        return sortOptions.some(option => option.id === value) ? value : 'recent';
    } catch {
        return 'recent';
    }
}

function activityTime(value) {
    if (!value)
        return null;
    const now = Date.now();
    return relativeDate(value, now) ?? (day.format(value) === day.format(now) ? clock.format(value) : shortDay.format(value));
}

function ConversationRow({ item, selected, selectChannel, refresh, userId, deleted, icon, editIcon }) {
    const row = useRef(null);
    const badgeId = useId();
    const [preview, setPreview] = useState(null);
    const { id, last_post_at: lastPostAt, total } = item;
    useEffect(() => {
        let active = true;
        const observer = new IntersectionObserver(entries => {
            if (!active || !entries.some(entry => entry.isIntersecting))
                return;
            observer.disconnect();
            rpc('latestPost', id).then(post => {
                if (active)
                    setPreview({ post });
            }).catch(() => {
                if (active)
                    setPreview(previous => previous?.post ? previous : { error: true });
            });
        });
        observer.observe(row.current);
        return () => { active = false; observer.disconnect(); };
    }, [id, lastPostAt, total, refresh]);

    const post = preview?.post && !deleted.has(preview.post.id) && !deleted.has(preview.post.rootId) ? preview.post : null;
    const timestamp = post?.created || lastPostAt;
    const text = replaceStandardEmoji(post?.message ?? '').replace(/\s+/gu, ' ').trim()
        || (post?.hasAttachment ? 'Attachment' : post ? 'Message' : '');
    const placeholder = preview?.error ? 'Preview unavailable'
        : preview || lastPostAt === 0 ? 'No messages yet' : '…';
    const unread = unreadCount(item);
    return <button ref={row} type="button" className={`conversation-row${unread ? ' unread-conversation' : ''}`}
        aria-label={channelName(item)} aria-current={selected ? 'true' : undefined} aria-describedby={unread ? badgeId : undefined}
        onClick={() => selectChannel(item)} onContextMenu={event => { event.preventDefault(); editIcon(item); }}>
        <ConversationAvatar channel={item} value={icon} />
        <span className="min-w-0 flex-1">
            <span className="conversation-row-title">
                <bdi>{channelName(item)}</bdi>
                {timestamp > 0 && <time dateTime={new Date(timestamp).toISOString()}
                    title={`${day.format(timestamp)} · ${clock.format(timestamp)}`}>{activityTime(timestamp)}</time>}
            </span>
            <span className="conversation-row-detail">
                <bdi className="flex-1">{post?.userId === userId && 'You: '}{text || placeholder}</bdi>
                {unread > 0 && <>
                    <span className={`unread-badge${item.mentions ? ' mention-badge' : ''}`} aria-hidden="true">
                        {item.mentions ? '@' : ''}{countLabel(unread)}
                    </span>
                    <span id={badgeId} className="sr-only">
                        {unread} unread {unread === 1 ? 'message' : 'messages'}{item.mentions ? `, ${item.mentions} mentions` : ''}
                    </span>
                </>}
            </span>
        </span>
    </button>;
}

export function Sidebar({ user, channel, selectChannel, state, signOut, selectedPost, openPost, openFilePost, target, icons, editIcon,
    closeSidebar, toggleRef }) {
    const viewport = useRef(null);
    const [tab, setTab] = useState('chats');
    const { team, teams, setTeam, channels, directs, categories, bookmarks, threads,
        previewRevisions, deleted, activity, sortStorageKey } = state;
    const [sort, setSort] = useState(() => savedSort(sortStorageKey));
    const [openedCategory, setOpenedCategory] = useState(null);
    const effectiveSort = sort === 'recent' && openedCategory ? 'category-recent' : sort;
    const sortIndex = sortOptions.findIndex(option => option.id === effectiveSort);
    const currentSort = sortOptions[sortIndex];
    const nextSort = sortOptions[(sortIndex + 1) % sortOptions.length];
    const tabIndex = sidebarTabs.findIndex(([id]) => id === tab);
    const channelNames = new Map([...channels.items, ...directs.items].map(item => [item.id, channelName(item)]));
    const unreadByTab = { chats: 0, threads: threads.items.reduce((sum, post) => sum + unreadCount(post), 0) };
    const unreadByTeam = new Map();
    for (const item of activity.channels.values()) {
        const count = unreadCount(item);
        unreadByTab.chats += count;
        if (item.teamId)
            unreadByTeam.set(item.teamId, (unreadByTeam.get(item.teamId) || 0) + count);
    }

    useEffect(() => {
        if (target) {
            setTab(target.tab);
            setOpenedCategory(target.category ? target : null);
        }
    }, [target]);

    useLayoutEffect(() => {
        const pages = viewport.current;
        function alignActiveTab() {
            pages.scrollTo({ left: pages.children[tabIndex].offsetLeft, behavior: 'instant' });
        }
        alignActiveTab();
        const observer = new ResizeObserver(alignActiveTab);
        observer.observe(pages);
        return () => observer.disconnect();
    }, [tabIndex]);

    function finishSwipe(event) {
        if (event.target !== event.currentTarget)
            return;
        const pages = event.currentTarget;
        if (!pages.clientWidth)
            return;
        const index = Math.round(pages.scrollLeft / pages.clientWidth);
        const id = sidebarTabs[index]?.[0];
        if (id && id !== tab)
            selectTab(id);
    }

    function selectTab(id) {
        setOpenedCategory(null);
        setTab(id);
    }

    function renderChannel(item) {
        return <ConversationRow key={item.id} item={item} selected={item.id === channel?.id} userId={user.id}
            selectChannel={selectChannel} refresh={previewRevisions[item.id] || 0} deleted={deleted}
            icon={icons.get(item.id)} editIcon={editIcon} />;
    }

    function cycleSort() {
        setOpenedCategory(null);
        setSort(nextSort.id);
        try {
            localStorage.setItem(sortStorageKey, nextSort.id);
        } catch {}
    }

    function renderView(id) {
        if (id === 'files')
            return <FilesList active={id === tab} openPost={openFilePost} selected={selectedPost} deleted={deleted} />;
        if (id === 'bookmarks' || id === 'threads')
            return <SavedList collection={id === 'threads' ? threads : bookmarks} mode={id}
                openPost={openPost} selected={selectedPost} channels={channelNames} />;

        const loading = teams.loading || channels.loading || directs.loading;
        const issue = teams.error || channels.error;
        function withActivity(item) {
            const info = activity.channels.get(item.id);
            return info ? { ...item, last_post_at: info.lastPostAt, total: info.total, unread: info.unread, mentions: info.mentions } : item;
        }
        const channelItems = channels.items.map(withActivity);
        const directItems = directs.items.map(withActivity);
        return <nav className="conversation-list min-h-0 flex-1 overflow-y-auto" aria-label="Chats">
            <div className="sidebar-section">
                <h2>{effectiveSort === 'recent' ? 'Recent conversations' : 'Conversations'}</h2>
                <IconButton icon={currentSort.icon} className="channel-sort"
                    label={`Chat sort: ${currentSort.label}. Switch to ${nextSort.label}.`} onClick={cycleSort} />
            </div>
            {issue && <Notice>{issue}</Notice>}
            {directs.error && <Notice>{directs.error}</Notice>}
            {activity.error && <p className="sidebar-status" role="status">Unread counts are temporarily out of sync.</p>}
            {!issue && !directs.error && !channelItems.length && !directItems.length && <p className="sidebar-status">
                {loading ? 'Loading conversations…' : 'No chats yet.'}
            </p>}
            {effectiveSort === 'recent' ? [...channelItems, ...directItems].sort(recentFirst).map(renderChannel)
                : <ChannelGroups items={channelItems} directs={directItems} categories={categories.items} sortChannels={recentFirst}
                    unreadCount={unreadCount} renderChannel={renderChannel} target={id === tab ? openedCategory : null} />}
        </nav>;
    }

    return (
        <aside id="conversation-sidebar" aria-label="Conversation sidebar" className="sidebar flex min-h-0 min-w-0 flex-col">
            <div className="sidebar-top">
                <IconButton ref={toggleRef} icon={PanelLeftClose} label="Close sidebar" className="sidebar-toggle"
                    aria-controls="conversation-sidebar" aria-expanded={true} onClick={closeSidebar} />
                <div className="sidebar-tabs" role="group" aria-label="Sidebar views">
                    {sidebarTabs.map(([id, label, Icon]) =>
                          <button type="button" key={id} aria-pressed={tab === id} aria-label={label}
                               title={unreadByTab[id] ? `${label} · ${unreadByTab[id]} unread` : label}
                               onClick={() => selectTab(id)}>
                             <Icon size={18} aria-hidden="true" />
                             {unreadByTab[id] > 0 && <span className="unread-badge tab-badge"
                                 aria-label={`${unreadByTab[id]} unread`}>{countLabel(unreadByTab[id])}</span>}
                        </button>)}
                </div>
            </div>
            <div ref={viewport} className="sidebar-pages" onScrollEnd={finishSwipe}>
                {sidebarTabs.map(([id]) => <div key={id} className="sidebar-page" inert={id !== tab}>
                    {(id === 'chats' || id === 'threads') && teams.items.length > 1 && <label className="team-picker">
                        <Users size={15} />
                        <select aria-label="Team" value={team || ''} onChange={event => {
                            setOpenedCategory(null);
                            setTeam(event.target.value);
                        }}>
                            {teams.items.map(item => <option key={item.id} value={item.id}>{item.display_name}
                                {unreadByTeam.get(item.id) ? ` (${unreadByTeam.get(item.id)} unread)` : ''}</option>)}
                        </select>
                        <ChevronDown size={13} />
                    </label>}
                    {renderView(id)}
                </div>)}
            </div>
            <footer className="account">
                <Avatar name={user.name} profile={user} />
                <div className="min-w-0 flex-1">
                    <bdi className="block truncate">{user.name}</bdi>
                    <span className="block truncate">@{user.username}</span>
                </div>
                <IconButton icon={LogOut} label="Sign out" onClick={signOut} />
            </footer>
        </aside>
    );
}
