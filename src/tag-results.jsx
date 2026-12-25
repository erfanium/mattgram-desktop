import { useEffect, useState } from 'react';

import { Avatar, Dialog, Notice, rpc } from './shared.jsx';

export function TagResults({ tag, team, channels, onOpen, onClose }) {
    const [result, setResult] = useState(null);
    useEffect(() => {
        let active = true;
        rpc('searchTag', team, tag).then(posts => {
            if (active)
                setResult({ posts });
        }).catch(error => {
            if (active)
                setResult({ error: error.message });
        });
        return () => { active = false; };
    }, [tag, team]);
    return <Dialog label={`Messages tagged ${tag}`} onClose={onClose}>
        {!result && <p className="timeline-status" role="status">Searching…</p>}
        {result?.error && <Notice>{result.error}</Notice>}
        {result?.posts?.length === 0 && <p className="timeline-status">No tagged messages found.</p>}
        <div className="tag-results">
            {result?.posts?.map(post => <button type="button" key={post.id} className="conversation-row saved-row"
                onClick={() => onOpen(post)}>
                <Avatar name={post.author.name} profile={post.author} />
                <span className="min-w-0 flex-1">
                    <span className="conversation-row-title"><bdi>{post.author.name}</bdi></span>
                    <span className="conversation-row-detail"><bdi>{post.message}</bdi></span>
                    <span className="saved-row-meta"><bdi>{channels.get(post.channelId) || 'Conversation'}</bdi></span>
                </span>
            </button>)}
        </div>
    </Dialog>;
}
