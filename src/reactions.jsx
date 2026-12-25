import { useCallback, useEffect, useMemo, useState } from 'react';

import { Emoji, EmojiChoices, favoriteEmoji } from './emoji.jsx';
import { Dialog } from './shared.jsx';

function loadReactionHistory(key) {
    try {
        const entries = JSON.parse(localStorage.getItem(key) ?? '[]');
        return new Set(entries.filter(entry => typeof entry === 'string' && /^[a-z0-9_+-]{1,64}:.+$/i.test(entry)));
    } catch {
        return new Set();
    }
}

export function useReactionShortcuts(server, userId, messages, replies, focusedReply) {
    const key = `mattermost:reaction-history:${server}:${userId}`;
    const [history, setHistory] = useState(() => loadReactionHistory(key));
    const remember = useCallback(entries => {
        setHistory(previous => {
            let next = previous;
            for (const entry of entries) {
                if (next.has(entry))
                    continue;
                if (next === previous)
                    next = new Set(previous);
                next.add(entry);
            }
            return next;
        });
    }, []);

    useEffect(() => {
        const entries = [];
        for (const post of [...(messages ?? []), ...(replies ?? []), ...(focusedReply ? [focusedReply] : [])]) {
            for (const reaction of post.reactions ?? []) {
                if (reaction.userId === userId)
                    entries.push(`${reaction.emoji}:${post.id}`);
            }
        }
        if (entries.length)
            remember(entries);
    }, [messages, replies, focusedReply, userId, remember]);

    useEffect(() => {
        try {
            localStorage.setItem(key, JSON.stringify([...history]));
        } catch {
            // Keep shortcuts available for the current session if storage is unavailable.
        }
    }, [key, history]);

    const shortcuts = useMemo(() => {
        const totals = new Map();
        for (const entry of history) {
            const emoji = entry.slice(0, entry.indexOf(':'));
            totals.set(emoji, (totals.get(emoji) ?? 0) + 1);
        }
        const ranked = [...totals.keys()].sort((left, right) => totals.get(right) - totals.get(left));
        return [...new Set([...ranked, ...favoriteEmoji])].slice(0, 3);
    }, [history]);

    return { shortcuts, rememberReaction: (postId, emoji) => remember([`${emoji}:${postId}`]) };
}

export function ReactionShortcuts({ shortcuts, reactions, userId, onToggle }) {
    return shortcuts.map(emoji => {
        const pressed = Boolean(reactions?.some(reaction => reaction.emoji === emoji && reaction.userId === userId));
        const label = `Toggle :${emoji}: reaction`;
        return <button key={emoji} type="button" className="icon-button reaction-shortcut" aria-label={label}
            aria-pressed={pressed} title={label} onClick={() => onToggle(emoji, !pressed)}>
            <Emoji name={emoji} decorative />
        </button>;
    });
}

export function ReactionList({ reactions, userId, onToggle }) {
    const byEmoji = new Map();
    for (const { emoji, userId: reactor, name } of reactions ?? []) {
        if (!byEmoji.has(emoji))
            byEmoji.set(emoji, new Map());
        byEmoji.get(emoji).set(reactor, reactor === userId ? 'You' : name || 'Unknown user');
    }
    if (!byEmoji.size)
        return null;
    return <div className="reaction-list" aria-label="Reactions">
        {[...byEmoji].map(([name, users]) => {
            const reactorNames = [...users.values()].map(person => `\u2068${person}\u2069`).join(', ');
            return <button key={name} type="button" className="reaction-chip"
                aria-pressed={users.has(userId)} aria-label={`${name}: ${users.size} ${users.size === 1 ? 'reaction' : 'reactions'}`}
                aria-description={reactorNames} title={`:${name}:\n${reactorNames}`}
                onClick={() => onToggle(name, !users.has(userId))}>
                <Emoji name={name} decorative /> {users.size}
            </button>;
        })}
    </div>;
}

export function ReactionPicker({ onPick, onClose }) {
    return <Dialog label="Add reaction" onClose={onClose}>
        <EmojiChoices onPick={onPick} />
    </Dialog>;
}
