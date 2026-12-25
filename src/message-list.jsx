import { Bookmark, Check, Copy, Hash, MessageSquare, Pencil, Pin, SmilePlus, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';

import { searchablePostText } from '../electron/post-attachments.js';
import { Markdown } from './markdown.jsx';
import { MessageAttachments } from './message-attachments.jsx';
import { PostFiles } from './post-files.jsx';
import { ReactionList, ReactionShortcuts } from './reactions.jsx';
import { relativeDate } from './relative-date.js';
import { Avatar, IconButton, rpc } from './shared.jsx';
import { PostPhoto } from './post-photo.jsx';

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

function CopyMessageButton({ text }) {
    const [feedback, setFeedback] = useState(null);
    useEffect(() => {
        if (!feedback)
            return;
        const timer = setTimeout(() => setFeedback(null), 2_000);
        return () => clearTimeout(timer);
    }, [feedback]);

    async function copy() {
        try {
            await rpc('copyMessage', text);
            setFeedback({ copied: true, label: 'Message copied' });
        } catch {
            setFeedback({ copied: false, label: 'Couldn’t copy message' });
        }
    }

    return <>
        <IconButton icon={feedback?.copied ? Check : Copy} label={feedback?.label ?? 'Copy message'} onClick={copy} />
        <span className="sr-only" role="status">{feedback?.label}</span>
    </>;
}

function CopyPostIdButton({ postId }) {
    const [feedback, setFeedback] = useState(null);
    useEffect(() => {
        if (!feedback)
            return;
        const timer = setTimeout(() => setFeedback(null), 2_000);
        return () => clearTimeout(timer);
    }, [feedback]);

    async function copy() {
        try {
            await rpc('copyMessage', postId);
            setFeedback({ copied: true, label: 'Post ID copied' });
        } catch {
            setFeedback({ copied: false, label: 'Couldn’t copy post ID' });
        }
    }

    return <>
        <IconButton icon={feedback?.copied ? Check : Hash} label={feedback?.label ?? 'Copy post ID'} onClick={copy} />
        <span className="sr-only" role="status">{feedback?.label}</span>
    </>;
}

export function MessageList({ posts, user, openThread, root, savedIds, toggleBookmark, selectedPost, onTag, react,
    reactionShortcuts = [], pickReaction, requestDelete, requestEdit, togglePin, readOnly = false }) {
    const now = Date.now();
    return posts.map((post, index) => {
        const original = root && post.id === root;
        const own = post.author.id === user.id;
        const sender = own ? 'You' : post.author.name;
        const date = day.format(post.created);
        const previous = posts[index - 1];
        const next = posts[index + 1];
        const separateDay = !root && (!previous || date !== day.format(previous.created));
        const grouped = post.author.id && !original && previous?.id !== root && !separateDay &&
            post.author.id === previous?.author.id;
        const joinNext = post.author.id && !original && next && post.author.id === next.author.id &&
            (root || day.format(next.created) === date);
        const bookmarked = savedIds?.has(post.id);
        const copyText = post.attachments?.length ? searchablePostText(post.message, post.attachments) : post.message;
        const photos = !readOnly ? post.photos : null;
        const hasPhotos = Boolean(photos?.length);
        const documents = !readOnly ? post.documents : null;
        const hasDocuments = Boolean(documents?.length);
        const showAttachmentLabel = post.hasFiles && !hasDocuments && (!hasPhotos || post.fileCount > photos.length);
        const showReplies = openThread && !root && post.replyCount > 0;
        const photoTimestamp = hasPhotos && !post.message?.trim() && !post.attachments?.length &&
            !showAttachmentLabel && !showReplies && !post.reactions?.length;
        const singlePhoto = photos?.length === 1 ? photos[0] : null;
        const ratio = singlePhoto?.width > 0 && singlePhoto.height > 0 ? singlePhoto.width / singlePhoto.height : null;
        return <Fragment key={post.id}>
            {separateDay && <div className="date-divider"><span title={date}>{relativeDate(post.created, now) ?? date}</span></div>}
            {root && previous?.id === root && <div className="thread-divider">Replies</div>}
            <article className={`message ${own ? 'outgoing' : 'incoming'}${grouped ? ' grouped' : ''}${original ? ' original-message' : ''}${selectedPost === post.id ? ' selected-message' : ''}`}
                data-post-id={post.id} aria-label={`Message from ${sender}`}>
                {!own && <div className="message-avatar">
                    {!joinNext && <Avatar name={sender} profile={post.author} />}
                </div>}
                <div className={`bubble${hasPhotos ? ' photo-bubble' : ''}${photoTimestamp ? ' photo-timestamp' : ''}`}
                    style={ratio ? { '--photo-ratio': ratio, '--photo-width': `${Math.min(480, 420 * ratio)}px` } : undefined}
                    title={grouped ? `${sender} · ${date} · ${clock.format(post.created)}` : undefined}>
                    {(!grouped || selectedPost === post.id) && <bdi className="message-author">{sender}</bdi>}
                    {hasPhotos && <ul className={`post-photos${singlePhoto ? '' : ' photo-album'}`} aria-label="Photos">
                        {photos.map(photo => <PostPhoto photo={photo} key={photo.id} />)}
                    </ul>}
                    {post.message && <Markdown onTag={onTag} localOnly={readOnly}>{post.message}</Markdown>}
                    {post.attachments?.length > 0 &&
                        <MessageAttachments attachments={post.attachments} onTag={onTag} readOnly={readOnly} />}
                    {hasDocuments && <PostFiles files={documents} />}
                    {showAttachmentLabel && <span className="attachment-label">Attachment</span>}
                    {!readOnly && <ReactionList reactions={post.reactions} userId={user.id}
                        onToggle={(emoji, add) => react(post.id, emoji, add)} />}
                    <div className="message-footer">
                        {showReplies && <button type="button" className="reply-count" onClick={() => openThread(post)}>
                            <MessageSquare size={13} />
                            {post.replyCount} {post.replyCount === 1 ? 'reply' : 'replies'}
                        </button>}
                        {post.pinned && <span className="pinned-flag" title="Pinned"><Pin size={12} aria-label="Pinned" /></span>}
                        {post.edited > post.created && <span title={`Edited ${day.format(post.edited)} · ${clock.format(post.edited)}`}>edited</span>}
                        <time dateTime={new Date(post.created).toISOString()}>{clock.format(post.created)}</time>
                    </div>
                    <div className={`message-actions${bookmarked ? ' has-bookmark' : ''}`}>
                        {copyText?.trim() && <CopyMessageButton text={copyText} />}
                        <CopyPostIdButton postId={post.id} />
                        {!readOnly && <>
                            {!root && <IconButton icon={MessageSquare} label="Reply in thread" onClick={() => openThread(post)} />}
                            <ReactionShortcuts shortcuts={reactionShortcuts} reactions={post.reactions} userId={user.id}
                                onToggle={(emoji, add) => react(post.id, emoji, add)} />
                            <IconButton icon={SmilePlus} label="Add reaction" onClick={() => pickReaction(post)} />
                            <IconButton icon={Bookmark} label={bookmarked ? 'Remove bookmark' : 'Bookmark message'}
                                aria-pressed={bookmarked} onClick={() => toggleBookmark(post, !bookmarked)} />
                            {togglePin && <IconButton icon={Pin} label={post.pinned ? 'Unpin message' : 'Pin message'}
                                aria-pressed={Boolean(post.pinned)} onClick={() => togglePin(post, !post.pinned)} />}
                            {own && requestEdit && <IconButton icon={Pencil} label="Edit message" onClick={() => requestEdit(post)} />}
                            {own && <IconButton icon={Trash2} label="Delete message" className="delete-action"
                                onClick={() => requestDelete(post)} />}
                        </>}
                    </div>
                </div>
            </article>
        </Fragment>;
    });
}
