import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MessageList } from './message-list.jsx';
import { rpc } from './shared.jsx';

export function SearchPreview({ item, revision, user }) {
    const [result, setResult] = useState(null);
    const timeline = useRef(null);
    const positioned = useRef(false);
    const id = item?.id;
    const posts = result?.posts;
    const missingProfiles = [...new Set(posts?.filter(post => post.needsProfile).map(post => post.author.id))].sort().join(',');

    useEffect(() => {
        if (!id)
            return;
        let active = true;
        rpc('searchContext', id).then(posts => {
            if (active)
                setResult(posts ? { posts } : { error: 'This message is no longer in the local index.' });
        }).catch(() => {
            if (active)
                setResult({ error: 'Message preview unavailable.' });
        });
        return () => { active = false; };
    }, [id, revision]);

    useEffect(() => {
        if (!missingProfiles)
            return;
        let active = true;
        rpc('searchContext', id, true).then(resolved => {
            if (!active || !resolved)
                return;
            const people = new Map(resolved.filter(post => !post.needsProfile).map(post => [post.author.id, post.author]));
            setResult(previous => previous?.posts ? { posts: previous.posts.map(post => {
                const author = people.get(post.author.id);
                return author ? { ...post, author, needsProfile: false } : post;
            }) } : previous);
        }).catch(() => {});
        return () => { active = false; };
    }, [id, missingProfiles]);

    useLayoutEffect(() => {
        const viewport = timeline.current;
        const anchor = viewport?.querySelector('.selected-message');
        if (positioned.current || !anchor)
            return;
        const target = anchor.getBoundingClientRect();
        const offset = Math.max(12, (viewport.clientHeight - target.height) / 2);
        viewport.scrollTop += target.top - viewport.getBoundingClientRect().top - offset;
        positioned.current = true;
    }, [posts]);

    return <section className="global-search-preview" aria-label="Message preview">
        <header><bdi>{item?.conversation || 'Message preview'}</bdi>
            {item?.rootId && <small>Thread</small>}</header>
        <div className="timeline global-search-timeline" ref={timeline} tabIndex={id ? 0 : undefined}
            role="region" aria-label="Conversation context">
            <div className="timeline-inner">
                {!posts && <p className="global-search-preview-status">{result?.error ||
                    (id ? 'Loading message preview…' : 'Select a message to preview it here.')}</p>}
                {posts && <MessageList posts={posts} user={user} root={item.rootId || null} selectedPost={id} readOnly />}
            </div>
        </div>
    </section>;
}
