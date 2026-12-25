import { useEffect, useState } from 'react';

import { rpc } from './shared.jsx';

function watchRequest(load, interval) {
    let active = true;
    let timer;
    async function run(background = false) {
        if (!background || !document.hidden)
            await load(background, () => active);
        if (active && interval)
            timer = setTimeout(() => void run(true), interval);
    }
    void run();
    return () => { active = false; clearTimeout(timer); };
}

export function useCollection(operation, key, refresh = 0) {
    const [result, setResult] = useState(null);
    useEffect(() => {
        if (key === null)
            return;
        return watchRequest(async (_background, active) => {
            try {
                const items = await rpc(operation, ...(key === undefined ? [] : [key]));
                if (active())
                    setResult({ key, refresh, items });
            } catch (error) {
                if (active())
                    setResult(previous => ({ key, refresh, error: error.message,
                        items: previous?.key === key ? previous.items : [] }));
            }
        }, 30_000);
    }, [operation, key, refresh]);
    return result && result.key === key
        ? { ...result, loading: result.refresh !== refresh } : { items: [], loading: key !== null };
}

export function useMessages(channel, root, revision, anchor = null) {
    const [result, setResult] = useState(null);
    useEffect(() => {
        if (!channel)
            return;
        return watchRequest(async (background, active) => {
            try {
                const posts = await rpc('messages', channel, root, anchor, background);
                if (active())
                    setResult({ channel, root, anchor, revision, posts });
            } catch (err) {
                if (active())
                    setResult(previous => ({
                        channel, root, anchor, revision, error: err.message,
                        posts: previous?.channel === channel && previous.root === root && previous.anchor === anchor
                            ? previous.posts : [],
                    }));
            }
        }, anchor ? 0 : 5_000);
    }, [channel, root, revision, anchor]);
    if (result?.channel !== channel || result?.root !== root || result?.anchor !== anchor)
        return { loading: Boolean(channel) };
    return { ...result, loading: result.revision !== revision };
}

export function useFilePosts(active, limit) {
    const [result, setResult] = useState(null);
    useEffect(() => {
        if (!active)
            return;
        return watchRequest(async (_background, current) => {
            try {
                const files = await rpc('filePosts', limit);
                if (current())
                    setResult({ ...files, limit });
            } catch (error) {
                if (current())
                    setResult(previous => ({ ...previous, error: error.message, limit }));
            }
        }, 5_000);
    }, [active, limit]);
    return { ...result, loading: result?.limit !== limit };
}
