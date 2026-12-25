import { useCallback, useEffect, useState } from 'react';

import { rpc } from './shared.jsx';

export function useConversationActivity(channelId, rootId, dialogOpen, openConversation) {
    const [snapshot, setSnapshot] = useState({ channels: [], error: false });
    const [latest, setLatest] = useState({});
    const [focused, setFocused] = useState(() => document.hasFocus() && !document.hidden);
    const [notificationTarget, setNotificationTarget] = useState(null);

    useEffect(() => {
        let active = true;
        let received = false;
        const unsubscribe = window.mattermost.onActivityChanged(value => {
            received = true;
            setSnapshot(value);
        });
        const unsubscribeClick = window.mattermost.onOpenConversation(setNotificationTarget);
        const updateFocus = () => setFocused(document.hasFocus() && !document.hidden);
        window.addEventListener('focus', updateFocus);
        window.addEventListener('blur', updateFocus);
        document.addEventListener('visibilitychange', updateFocus);
        rpc('activity').then(value => {
            if (active && !received)
                setSnapshot(value);
        }).catch(() => {});
        return () => {
            active = false;
            unsubscribe();
            unsubscribeClick();
            window.removeEventListener('focus', updateFocus);
            window.removeEventListener('blur', updateFocus);
            document.removeEventListener('visibilitychange', updateFocus);
        };
    }, []);

    useEffect(() => {
        if (notificationTarget) {
            setNotificationTarget(null);
            openConversation(notificationTarget);
        }
    }, [notificationTarget, openConversation]);

    const reportLatest = useCallback((id, through) => setLatest(previous => {
        if (through === null && id in previous) {
            const next = { ...previous };
            delete next[id];
            return next;
        }
        return through !== null && previous[id] !== through ? { ...previous, [id]: through } : previous;
    }), []);

    const channels = new Map(snapshot.channels.map(item => [item.id, item]));
    const selected = channels.get(channelId);
    const unread = Math.max(selected?.unread ?? 0, selected?.mentions ?? 0);
    const through = dialogOpen ? undefined : latest[channelId];
    const threadThrough = dialogOpen || !rootId ? undefined : latest[rootId];
    const visibleThread = threadThrough !== undefined ? rootId : null;
    const atLatest = through !== undefined;

    useEffect(() => {
        let active = true;
        rpc('conversationView', dialogOpen ? null : channelId, visibleThread, atLatest).then(() => {
            if (active && focused && atLatest && unread)
                return rpc('readChannel', channelId, through);
        }).catch(() => {});
        return () => { active = false; };
    }, [channelId, dialogOpen, visibleThread, atLatest, focused, through, unread, snapshot]);

    return { channels, error: snapshot.error, reportLatest, threadThrough: focused ? threadThrough : undefined };
}
