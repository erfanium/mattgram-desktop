import { useCallback, useRef, useState } from 'react';

import { rpc } from './shared.jsx';

export const isDirect = channel => channel?.type === 'D' || channel?.type === 'G';

const initialSelection = {
    team: null, channel: null, thread: null, selectedPost: null, anchor: null,
    sidebarVisible: true, sidebarTarget: null,
};

export function useWorkspaceNavigation(teams, onError) {
    const [selection, setSelection] = useState(initialSelection);
    const navigation = useRef(0);
    const activeTeam = teams.find(item => item.id === selection.team)?.id || teams[0]?.id || null;

    function selectChannel(item) {
        navigation.current++;
        setSelection(current => ({
            ...current, channel: item, sidebarVisible: false, selectedPost: null, anchor: null,
            thread: current.channel?.id === item.id ? current.thread : null,
        }));
    }

    function selectTeam(team, category) {
        navigation.current++;
        setSelection(current => {
            const next = { ...current, team, anchor: null, selectedPost: null };
            if (!isDirect(current.channel))
                Object.assign(next, { channel: null, thread: null, sidebarVisible: true });
            if (category)
                Object.assign(next, { sidebarTarget: { tab: 'chats', category }, sidebarVisible: true });
            return next;
        });
    }

    async function openSearchResult(result, sidebarTab = 'chats') {
        if (result.kind === 'category') {
            selectTeam(result.teamId, result.id);
            return;
        }
        const request = ++navigation.current;
        try {
            const [item, reply] = await Promise.all([
                rpc('channel', result.channelId),
                result.rootId ? rpc('searchPost', result.channelId, result.id) : null,
            ]);
            if (request !== navigation.current)
                return;
            navigation.current++;
            const selectedPost = result.kind === 'message' ? result.id : null;
            setSelection(current => ({
                ...current, team: item.team_id || current.team, channel: item, sidebarVisible: false,
                sidebarTarget: { tab: sidebarTab },
                thread: reply ? { id: reply.rootId, teamId: item.team_id || activeTeam, focusedReply: reply } : null,
                selectedPost, anchor: reply ? null : selectedPost,
            }));
        } catch (error) {
            if (request === navigation.current)
                onError(error.message);
        }
    }

    async function openSavedPost(post, followed, knownChannel) {
        const request = ++navigation.current;
        try {
            const item = knownChannel || await rpc('channel', post.channelId);
            if (request !== navigation.current)
                return;
            navigation.current++;
            setSelection(current => ({
                ...current, channel: item, sidebarVisible: false, selectedPost: followed ? null : post.id, anchor: null,
                thread: {
                    id: post.rootId || post.id, teamId: item.team_id || activeTeam, followed,
                    focusedReply: post.rootId ? post : null,
                },
            }));
        } catch (error) {
            if (request === navigation.current)
                onError(error.message);
        }
    }

    function openThread(post) {
        navigation.current++;
        setSelection(current => ({ ...current, selectedPost: null, thread: post }));
    }

    function closeThread() {
        setSelection(current => ({ ...current, thread: null, selectedPost: null }));
    }

    function showSidebar() {
        setSelection(current => ({ ...current, sidebarVisible: true }));
    }

    function jumpToLatest(request = navigation.current) {
        if (request === navigation.current)
            setSelection(current => ({ ...current, anchor: null, selectedPost: null }));
    }

    function forgetPost(id) {
        setSelection(current => {
            let thread = current.thread;
            if (thread?.id === id)
                thread = null;
            else if (thread?.focusedReply?.id === id)
                thread = { ...thread, focusedReply: null };
            return {
                ...current, thread,
                anchor: current.anchor === id ? null : current.anchor,
                selectedPost: current.selectedPost === id ? null : current.selectedPost,
            };
        });
    }

    const updateThread = useCallback(update => {
        setSelection(current => {
            const thread = update(current.thread);
            return thread === current.thread ? current : { ...current, thread };
        });
    }, []);

    return {
        ...selection, activeTeam, selectChannel, selectTeam, openSearchResult, openSavedPost, openThread,
        closeThread, showSidebar, jumpToLatest, forgetPost, updateThread,
        currentNavigation: () => navigation.current,
    };
}
