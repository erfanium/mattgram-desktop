import { Database, Folder, Hash, MessageSquare, Search, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { replaceStandardEmoji } from './emoji.jsx';
import { relativeDate } from './relative-date.js';
import { SearchPreview } from './search-preview.jsx';
import { Avatar, IconButton, rpc } from './shared.jsx';

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const reindexCommand = { id: '/reindex', kind: 'command', title: '/reindex', detail: 'Rebuild the local search index' };
const reindexStatus = {
    queued: 'Search index rebuild queued.',
    running: 'Rebuilding the search index in the background…',
    complete: 'Search index rebuilt.',
    failed: 'Couldn’t rebuild the search index. Run /reindex to try again.',
};

export function GlobalSearch({ onClose, onOpen, dmPeople, user }) {
    const [query, setQuery] = useState('');
    const [result, setResult] = useState(null);
    const [active, setActive] = useState(null);
    const [commandError, setCommandError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const dialog = useRef(null);
    const input = useRef(null);
    const selected = useRef(null);
    const listId = useId();
    const current = result?.query === query ? result : null;
    const command = query.trim().toLowerCase();
    const commandMode = command.startsWith('/');
    const items = commandMode ? (reindexCommand.id.startsWith(command) ? [reindexCommand] : []) : current?.items ?? [];
    const reindexBusy = submitting || ['queued', 'running'].includes(result?.reindex);
    const activeIndex = items.findIndex(item => item.kind === active?.kind && item.id === active.id);
    const currentIndex = activeIndex < 0 && items.length ? 0 : activeIndex;
    const currentItem = items[currentIndex];

    useLayoutEffect(() => {
        const element = dialog.current;
        element.showModal();
        input.current.focus();
        return () => element.close();
    }, []);

    useEffect(() => {
        let stopped = false;
        let timer;
        let revision;
        async function update() {
            try {
                const data = await rpc('globalSearch', commandMode ? null : query, revision);
                if (stopped)
                    return;
                revision = data.revision;
                setResult(previous => ({ query, ...data, items: data.results ?? previous?.items ?? [] }));
            } catch (error) {
                if (stopped)
                    return;
                revision = undefined;
                setResult({ query, items: [], warning: error.message });
            }
            timer = setTimeout(update, 750);
        }
        timer = setTimeout(update, query ? 35 : 0);
        return () => { stopped = true; clearTimeout(timer); };
    }, [query, commandMode]);

    useEffect(() => {
        selected.current?.scrollIntoView({ block: 'nearest' });
    }, [currentIndex]);

    async function choose(item) {
        if (item.kind !== 'command') {
            onOpen(item);
            return;
        }
        if (reindexBusy)
            return;
        setSubmitting(true);
        setCommandError('');
        try {
            const reindex = await rpc('reindexSearch');
            setResult(previous => ({ ...previous, reindex }));
        } catch (error) {
            setCommandError(error.message);
        } finally {
            setSubmitting(false);
        }
    }

    function onKeyDown(event) {
        if (event.nativeEvent.isComposing)
            return;
        if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
        }
        if (!items.length)
            return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive(items[(currentIndex + step + items.length) % items.length]);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            void choose(items[currentIndex]);
        }
    }

    const firstMessage = items.findIndex(item => item.kind === 'message');
    const previewItem = currentItem?.kind === 'message' ? currentItem : null;
    const progress = result?.reindex && (commandMode || reindexBusy) ? reindexStatus[result.reindex] : '';
    const status = (commandMode && commandError) || [progress, current?.warning].filter(Boolean).join(' ') || (commandMode
        ? (items.length ? 'Press Enter to run.' : 'No matching commands.')
        : current?.indexing
        ? 'Indexing conversation history in the background…'
        : !current ? 'Searching…'
        : !items.length ? (query.trim() ? 'No matching conversations or messages.' : 'No recent conversations.')
        : '');
    return <dialog ref={dialog} className="global-search"
        aria-label="Search Mattermost" closedby="any"
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <div className="global-search-input">
            <Search size={18} aria-hidden="true" />
            <input ref={input} role="combobox" aria-label="Search conversations and messages" aria-controls={listId}
                aria-expanded="true" aria-autocomplete="list"
                aria-activedescendant={currentIndex >= 0 ? `${listId}-${currentIndex}` : undefined}
                value={query} dir="auto" maxLength={240} placeholder="Search conversations and messages"
                onChange={event => { setQuery(event.target.value); setActive(null); setCommandError(''); }}
                onKeyDown={onKeyDown} />
            <IconButton icon={X} label="Close dialog" onClick={onClose} />
        </div>
        <div className="global-search-content">
            <div className="global-search-results">
                <div role="listbox" aria-label="Search results" id={listId}>
                    {items.map((item, index) => {
                        const message = item.kind === 'message';
                        const commandItem = item.kind === 'command';
                        const peer = item.kind === 'channel' ? dmPeople.get(item.channelId) : null;
                        const direct = peer || (item.kind === 'channel' && !item.teamId && item.detail.startsWith('Direct message'));
                        const Icon = commandItem ? Database : message ? MessageSquare : item.kind === 'category' ? Folder : Hash;
                        const label = commandItem ? 'Commands' : index === firstMessage ? 'Messages' : index === 0
                            ? (query.trim() ? 'Conversations and groups' : 'Recent conversations') : null;
                        return <div key={`${item.kind}:${item.id}`} role="presentation">
                            {label && <p className="global-search-section" role="presentation">{label}</p>}
                            <div role="option" id={`${listId}-${index}`} aria-selected={index === currentIndex}
                                aria-disabled={commandItem && reindexBusy ? true : undefined}
                                ref={index === currentIndex ? selected : undefined} className="global-search-result"
                                onMouseDown={event => event.preventDefault()} onClick={() => void choose(item)}>
                                {direct ? <Avatar name={peer?.name || item.title} profile={peer} /> : <Icon size={16} aria-hidden="true" />}
                                <span className="global-search-result-text">
                                    <bdi>{message ? replaceStandardEmoji(item.detail) || 'Message' : peer?.name || item.title}</bdi>
                                    <small>{message ? <><bdi>{item.conversation}</bdi> · <time
                                        dateTime={new Date(item.created).toISOString()} title={date.format(item.created)}>
                                        {relativeDate(item.created) ?? date.format(item.created)}</time>
                                        {item.rootId && ' · Reply'}</> : peer ? <>Direct message · <bdi>@{peer.username}</bdi></>
                                        : <bdi>{item.detail}</bdi>}</small>
                                </span>
                            </div>
                        </div>;
                    })}
                </div>
                <p className="global-search-status" role="status">{status}</p>
            </div>
            <SearchPreview key={previewItem?.id ?? 'empty'} item={previewItem}
                revision={current?.revision} user={user} />
        </div>
    </dialog>;
}
