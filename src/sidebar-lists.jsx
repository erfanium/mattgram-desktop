import { Bookmark, ChevronDown, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { PostFiles } from './post-files.jsx';
import { relativeDate } from './relative-date.js';
import { Avatar, Notice } from './shared.jsx';
import { useFilePosts } from './workspace-queries.js';

const filesPageSize = 40;
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function channelGroups(items, directs, categories) {
    const remaining = new Map(items.map(channel => [channel.id, channel]));
    const groups = categories.map(category => {
        const channels = category.channels.flatMap(id => {
            const channel = remaining.get(id);
            remaining.delete(id);
            return channel ? [channel] : [];
        });
        return { ...category, channels };
    }).filter(group => group.channels.length);
    if (remaining.size)
        groups.push({ id: 'other-channels', name: 'Channels', channels: [...remaining.values()] });
    if (directs.length)
        groups.push({ id: 'direct', name: 'Direct', channels: directs });
    return groups;
}

export function ChannelGroups({ items, directs, categories, sortChannels, unreadCount, renderChannel, target }) {
    const [collapsed, setCollapsed] = useState({});
    const [handledTarget, setHandledTarget] = useState(null);
    const targetSection = useRef(null);
    useEffect(() => {
        if (target && target !== handledTarget && targetSection.current) {
            targetSection.current.scrollIntoView({ block: 'nearest' });
            setCollapsed(previous => ({ ...previous, [target.category]: false }));
            setHandledTarget(target);
        } else if (!target && handledTarget) {
            setHandledTarget(null);
        }
    }, [target, handledTarget, items, categories]);
    return channelGroups(items, directs, categories).map(group => {
        const open = !(collapsed[group.id] ?? group.collapsed);
        const unread = group.channels.reduce((sum, channel) => sum + unreadCount(channel), 0);
        return <section key={group.id} ref={target?.category === group.id ? targetSection : undefined} className="channel-category">
            <h3 className="sidebar-section channel-section"><button type="button" aria-expanded={open}
                onClick={() => setCollapsed(previous => ({ ...previous, [group.id]: open }))}>
                <ChevronDown size={13} aria-hidden="true" /> <bdi>{group.name}</bdi>
                {unread > 0 && <span className="unread-badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
            </button></h3>
            {open && [...group.channels].sort(sortChannels).map(renderChannel)}
        </section>;
    });
}

export function SavedList({ collection, mode, openPost, selected, channels }) {
    const [unreadOnly, setUnreadOnly] = useState(false);
    const threads = mode === 'threads';
    const visible = threads && unreadOnly ? collection.items.filter(post => post.unread || post.mentions) : collection.items;
    const Icon = threads ? MessageSquare : Bookmark;
    return <nav className="conversation-list min-h-0 flex-1 overflow-y-auto" aria-label={threads ? 'Followed threads' : 'Bookmarks'}>
        <div className="sidebar-section">
            <h2>{threads ? 'Followed threads' : 'Saved messages'}</h2>
            {threads && <button type="button" className="subtle-button" aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly(!unreadOnly)}>Unread</button>}
        </div>
        {collection.error && <Notice>{collection.error}</Notice>}
        {collection.loading && <p className="sidebar-status">Loading…</p>}
        {!collection.loading && !collection.error && !visible.length && <p className="sidebar-status">
            {threads
                ? (unreadOnly ? 'No unread threads.' : 'Follow a thread to see it here.')
                : 'Bookmark a message to see it here.'}
        </p>}
        {visible.map(post => <button type="button" key={post.id} className="conversation-row saved-row"
            aria-current={selected === post.id ? 'true' : undefined} onClick={() => openPost(post, threads)}>
            <Avatar name={post.author.name} profile={post.author} />
            <span className="min-w-0 flex-1">
                <span className="conversation-row-title">
                    <bdi>{post.author.name}</bdi>
                    {threads && Boolean(post.unread || post.mentions) && <span className="unread-badge"
                        aria-label={`${post.unread || 0} unread replies, ${post.mentions || 0} mentions`}>
                        {post.mentions ? `@${post.mentions}` : post.unread}
                    </span>}
                </span>
                <span className="conversation-row-detail"><bdi>{post.message?.replace(/\s+/gu, ' ').trim() ||
                    (post.hasFiles ? 'Attachment' : 'Message')}</bdi></span>
                <span className="saved-row-meta"><Icon size={12} aria-hidden="true" />
                    <bdi>{channels.get(post.channelId) || 'Conversation'}</bdi>
                    {threads && <span>· {post.replyCount} {post.replyCount === 1 ? 'reply' : 'replies'}</span>}
                </span>
            </span>
        </button>)}
    </nav>;
}

export function FilesList({ active, openPost, selected, deleted }) {
    const [limit, setLimit] = useState(filesPageSize);
    const { posts, hasMore, loading, indexing, error, warning } = useFilePosts(active, limit);
    const visible = posts?.filter(post => !deleted.has(post.id) && !deleted.has(post.rootId)) ?? [];
    const now = Date.now();
    return <nav className="conversation-list min-h-0 flex-1 overflow-y-auto" aria-label="Files">
        <div className="sidebar-section"><h2>Files</h2></div>
        {error && <Notice>{error}</Notice>}
        {warning && !error && <p className="sidebar-status" role="status">{warning}</p>}
        {!visible.length && !error && <p className="sidebar-status" role="status">
            {loading ? 'Loading files…' : indexing ? 'Looking for files as conversation history syncs…' : 'No files found.'}
        </p>}
        <ul className="sidebar-file-posts">
            {visible.map(post => {
                const caption = post.message.replace(/\s+/gu, ' ').trim();
                return <li className="conversation-row saved-row sidebar-file-post" key={post.id}
                    aria-current={selected === post.id ? 'true' : undefined}>
                    <button type="button" className="sidebar-file-header" onClick={() => openPost(post)}>
                        <Avatar name={post.author.name} profile={post.author} />
                        <span className="min-w-0 flex-1">
                            <span className="conversation-row-title">
                                <bdi title={post.author.name}>{post.author.name}</bdi>
                            </span>
                            {caption && !post.documents.some(file => file.name === caption) &&
                                <span className="conversation-row-detail"><bdi>{caption}</bdi></span>}
                            <span className="saved-row-meta">
                                <bdi title={post.conversation}>{post.conversation}</bdi>
                                {post.rootId && <span>· Reply</span>}
                                <time dateTime={new Date(post.created).toISOString()} title={date.format(post.created)}>
                                    · {relativeDate(post.created, now) ?? date.format(post.created)}
                                </time>
                            </span>
                        </span>
                    </button>
                    <PostFiles files={post.documents} compact />
                </li>;
            })}
        </ul>
        {hasMore && <div className="sidebar-section">
            <button type="button" className="subtle-button" disabled={loading} onClick={() => setLimit(limit + filesPageSize)}>
                {loading ? 'Loading…' : 'Load older files'}
            </button>
        </div>}
    </nav>;
}
