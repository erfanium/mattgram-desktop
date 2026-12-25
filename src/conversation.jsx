import { ArrowDown, ArrowLeft, Bell, BellOff, MessageCircle, MessageSquare, Pin, Search, SearchX, Tags, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';

import { ConversationAvatar } from './conversation-avatar.jsx';
import { MessageComposer } from './message-composer.jsx';
import { MessageList } from './message-list.jsx';
import { IconButton, Notice, channelName } from './shared.jsx';

const isAtBottom = element => element.scrollHeight - element.scrollTop - element.clientHeight < 32;

export function Conversation({ channel, root, user, autoFocus, draft, setDraft, photos, setPhotos, openThread, snapshot, refresh, send, sending, latest,
    goBack, closeThread, savedIds, toggleBookmark, selectedPost, follow, onTag, react, reactionShortcuts, pickReaction, mentionTeam,
    requestDelete, saveEdit, reportLatest, icon, editIcon, editAliases, searchExcluded, toggleSearchExclusion,
    pinned, openPinned, togglePin }) {
    const [feedback, setFeedback] = useState('');
    const [pinnedIndex, setPinnedIndex] = useState(null);
    const [edit, setEdit] = useState(null);
    const [savingEdit, setSavingEdit] = useState(false);
    const pendingEdit = useRef(false);
    const timeline = useRef(null);
    const composer = useRef(null);
    const scrollNext = useRef(!root || !selectedPost);
    const atBottom = useRef(false);
    const lastSelection = useRef(null);
    const name = channelName(channel);
    const viewingHistory = Boolean(latest);
    const subtitle = root ? name : channel.purpose;
    const { posts, loading, error } = snapshot;
    const lastPost = posts?.at(-1);
    const pinnedCount = !root && pinned ? pinned.length : 0;
    const pinnedPost = pinnedCount ? pinned[Math.min(pinnedIndex ?? pinnedCount - 1, pinnedCount - 1)] : null;
    const pinnedText = pinnedPost && (pinnedPost.message?.trim() || (pinnedPost.hasFiles ? 'Attachment' : '')).replace(/\s+/g, ' ');

    useLayoutEffect(() => {
        const element = timeline.current;
        const form = composer.current;
        function reserveComposerSpace() {
            if (!form.getClientRects().length)
                return;
            const keepAtBottom = isAtBottom(element);
            element.style.setProperty('--composer-height', `${form.offsetHeight}px`);
            if (keepAtBottom)
                element.scrollTop = element.scrollHeight;
        }
        reserveComposerSpace();
        const observer = new ResizeObserver(reserveComposerSpace);
        observer.observe(form, { box: 'border-box' });
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        if (!selectedPost)
            lastSelection.current = null;
        if (!posts?.length)
            return;
        const element = timeline.current;
        if (selectedPost && selectedPost !== lastSelection.current) {
            const target = [...element.querySelectorAll('[data-post-id]')]
                .find(message => message.dataset.postId === selectedPost);
            if (target) {
                target.scrollIntoView({ block: 'center' });
                lastSelection.current = selectedPost;
                scrollNext.current = false;
                atBottom.current = isAtBottom(element);
            }
        } else if (element.getClientRects().length && (scrollNext.current || (!viewingHistory && atBottom.current))) {
            element.scrollTop = element.scrollHeight;
            scrollNext.current = false;
            atBottom.current = true;
        }
    }, [posts, selectedPost, viewingHistory]);

    useLayoutEffect(() => {
        const element = timeline.current;
        function report() {
            const visible = element.getClientRects().length > 0;
            reportLatest(root || channel.id, visible && !viewingHistory && !loading && !error && isAtBottom(element)
                ? lastPost?.created ?? 0 : null);
        }
        function scroll() {
            atBottom.current = isAtBottom(element);
            report();
        }
        report();
        const observer = new ResizeObserver(report);
        observer.observe(element);
        element.addEventListener('scroll', scroll);
        return () => {
            observer.disconnect();
            element.removeEventListener('scroll', scroll);
            reportLatest(root || channel.id, null);
        };
    }, [channel.id, root, lastPost, loading, error, viewingHistory, reportLatest]);

    function requestEdit(post) {
        if (!pendingEdit.current) {
            setFeedback('');
            setEdit({ post, draft: post.message ?? '' });
        }
    }

    function cancelEdit() {
        setEdit(null);
        setFeedback('');
    }

    async function submit(event) {
        event.preventDefault();
        if (edit) {
            if (pendingEdit.current || !edit.draft.trim())
                return;
            if (edit.draft === edit.post.message) {
                cancelEdit();
                return;
            }
            pendingEdit.current = true;
            setSavingEdit(true);
            setFeedback('');
            try {
                await saveEdit(edit.post, edit.draft);
                setEdit(null);
            } catch (err) {
                setFeedback(err.message);
            } finally {
                pendingEdit.current = false;
                setSavingEdit(false);
            }
            return;
        }
        if (sending || (!draft.trim() && !photos.length) || (root && !posts?.length))
            return;
        setFeedback('');
        try {
            await send(draft, photos);
            scrollNext.current = true;
            refresh();
        } catch (err) {
            setFeedback(err.message);
        }
    }

    return <section className={`chat flex min-h-0 min-w-0 flex-col ${root ? 'thread-panel' : 'channel-panel'}`} aria-label={root ? 'Thread' : name}>
        <header className="chat-header">
            {!root && <IconButton icon={ArrowLeft} label="Back to conversations" className="mobile-back" onClick={goBack} />}
            {root ? <span className="conversation-icon type-thread"><MessageSquare size={19} /></span> :
                <ConversationAvatar channel={channel} value={icon} onEdit={editIcon} />}
            <div className="chat-heading min-w-0 flex-1">
                <h1 className="truncate"><bdi>{root ? 'Thread' : name}</bdi></h1>
                {subtitle && <p className="truncate"><bdi>{subtitle}</bdi></p>}
            </div>
            {!root && channel.type === 'D' && <IconButton icon={Tags} label="Search aliases"
                onClick={() => editAliases(channel)} />}
            {!root && <IconButton icon={searchExcluded ? SearchX : Search}
                label={searchExcluded ? 'Index messages for search' : 'Exclude messages from search index'}
                onClick={toggleSearchExclusion} />}
            {latest && <IconButton icon={ArrowDown} label="Jump to latest messages" onClick={() => {
                scrollNext.current = true;
                latest();
            }} />}
            {follow && <IconButton icon={follow.active ? BellOff : Bell}
                label={follow.active ? 'Unfollow thread' : 'Follow thread'} onClick={follow.toggle} />}
            {root && <IconButton icon={X} label="Close thread" className="thread-close" onClick={closeThread} />}
        </header>
        {pinnedPost && <button type="button" className="pinned-bar" onClick={() => {
            const index = Math.min(pinnedIndex ?? pinnedCount - 1, pinnedCount - 1);
            setPinnedIndex((index - 1 + pinnedCount) % pinnedCount);
            openPinned(pinnedPost);
        }}>
            <Pin size={15} aria-hidden="true" />
            <span className="pinned-text min-w-0 flex-1">
                <strong>{pinnedCount > 1
                    ? `Pinned message ${Math.min(pinnedIndex ?? pinnedCount - 1, pinnedCount - 1) + 1} of ${pinnedCount}`
                    : 'Pinned message'}</strong>
                <bdi className="truncate">{pinnedPost.author.name}: {pinnedText}</bdi>
            </span>
        </button>}
        <div className="conversation-body">
            <div ref={timeline} className="timeline overflow-y-auto">
                <div className="timeline-inner">
                    {error && <Notice>{error}</Notice>}
                    {loading && !posts?.length && <p className="timeline-status">Loading {root ? 'thread' : 'messages'}…</p>}
                    {!loading && !error && !posts?.length &&
                        <div className="empty-chat"><MessageCircle size={30} /><h2>No messages yet</h2><p>Start the conversation below.</p></div>}
                    {posts?.length > 0 && <MessageList posts={posts} user={user} root={root} openThread={openThread}
                        savedIds={savedIds} toggleBookmark={toggleBookmark} selectedPost={selectedPost}
                        onTag={onTag} react={react} reactionShortcuts={reactionShortcuts} pickReaction={pickReaction}
                        requestDelete={requestDelete} requestEdit={requestEdit} togglePin={togglePin} />}
                    {root && posts?.length === 1 && !loading && <p className="timeline-status">No replies yet.</p>}
                </div>
            </div>
            <MessageComposer ref={composer} channel={channel.id} team={mentionTeam} root={root} autoFocus={autoFocus}
                draft={edit ? edit.draft : draft}
                setDraft={edit ? value => setEdit(previous => ({ ...previous, draft: value })) : setDraft}
                photos={photos} setPhotos={setPhotos} setFeedback={setFeedback}
                editing={edit?.post.id} cancelEdit={cancelEdit}
                editLast={!viewingHistory && !loading && !error && lastPost?.author.id === user.id && lastPost.id !== root
                    ? () => requestEdit(lastPost) : null}
                sending={edit ? savingEdit : sending} blocked={!edit && Boolean(root && !posts?.length)} submit={submit}
                feedback={feedback} dismiss={() => setFeedback('')} />
        </div>
    </section>;
}
