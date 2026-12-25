import { ArrowUp, Check, Plus, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { Avatar, IconButton, Notice, rpc } from './shared.jsx';
import { isPhoto, MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_SIZE_ERROR } from '../electron/photo-attachments.js';

function activeMention(draft, caret) {
    if (caret === null)
        return null;
    const match = draft.slice(0, caret).match(/(?<![\p{L}\p{M}\p{N}_.@-])@([\p{L}\p{M}\p{N}_.-]{0,100})$/u);
    if (!match)
        return null;
    const suffix = draft.slice(caret).match(/^[\p{L}\p{M}\p{N}_.-]*/u)[0];
    return { start: match.index, end: caret + suffix.length, query: match[1] };
}

function PhotoPreview({ file, sending, remove }) {
    const [src, setSrc] = useState('');
    useEffect(() => {
        const url = URL.createObjectURL(file);
        setSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);
    return <li className="composer-photo">
        {src && <img src={src} alt="" onError={() => setSrc('')} />}
        <bdi title={file.name}>{file.name}</bdi>
        <IconButton icon={X} label={`Remove ${file.name}`} disabled={sending} onClick={remove} />
    </li>;
}

export function MessageComposer({ ref, channel, team, root, autoFocus, draft, setDraft, photos, setPhotos, sending, blocked,
    feedback, setFeedback, dismiss, submit,
    editing, cancelEdit, editLast }) {
    const field = useRef(null);
    const picker = useRef(null);
    const list = useRef(null);
    const listId = useId();
    const [caret, setCaret] = useState(null);
    const [dismissed, setDismissed] = useState(null);
    const [composing, setComposing] = useState(false);
    const [result, setResult] = useState(null);
    const [highlight, setHighlight] = useState(null);
    const mention = !composing && activeMention(draft, caret);
    const token = mention && `${mention.start}:${mention.end}:${mention.query}`;
    const query = token && token !== dismissed ? mention.query : null;
    const current = result?.query === query && result.channel === channel && result.team === team ? result : null;
    const people = current?.people ?? [];
    const active = Math.min(highlight?.token === token ? highlight.index : 0, people.length - 1);
    const optionId = index => `${listId}-${index}`;
    const canAttach = !editing && !sending && !blocked;

    function attach(files) {
        if (!canAttach || !files.length)
            return;
        const next = [...photos];
        let total = photos.reduce((bytes, { file }) => bytes + file.size, 0);
        let error = '';
        for (const file of files) {
            if (!file.size || !isPhoto(file.name, file.type)) {
                error = 'Only non-empty image files can be attached.';
                continue;
            }
            if (next.length >= MAX_PHOTOS) {
                error = `Attach up to ${MAX_PHOTOS} photos per message.`;
                break;
            }
            if (total + file.size > MAX_PHOTO_BYTES) {
                error = PHOTO_SIZE_ERROR;
                continue;
            }
            total += file.size;
            next.push({ id: crypto.randomUUID(), file });
        }
        if (next.length > photos.length)
            setPhotos(next);
        setFeedback(error);
    }

    function paste(event) {
        const files = [...event.clipboardData.files];
        if (files.length === 0)
            return;
        event.preventDefault();
        attach(files);
    }

    useEffect(() => {
        if (query === null)
            return;
        let disposed = false;
        const timer = setTimeout(() => {
            rpc('mentionUsers', channel, team, query).then(people => {
                if (!disposed)
                    setResult({ query, channel, team, people });
            }).catch(error => {
                if (!disposed)
                    setResult({ query, channel, team, error: error.message });
            });
        }, query ? 140 : 0);
        return () => { disposed = true; clearTimeout(timer); };
    }, [channel, team, query]);

    useLayoutEffect(() => {
        if (active >= 0)
            list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
    }, [active, current]);

    useLayoutEffect(() => {
        if (autoFocus)
            field.current.focus({ preventScroll: true });
    }, [autoFocus]);

    useLayoutEffect(() => {
        if (!editing)
            return;
        const input = field.current;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    }, [editing]);

    function updateCaret(event) {
        const { selectionStart, selectionEnd } = event.currentTarget;
        setCaret(selectionStart === selectionEnd ? selectionStart : null);
    }

    function choose(person) {
        const before = draft.slice(0, mention.start);
        const after = draft.slice(mention.end);
        const insertion = `@${person.username}${/^\s/u.test(after) ? '' : ' '}`;
        if (before.length + insertion.length + after.length > 12000)
            return;
        const position = before.length + insertion.length;
        setDraft(before + insertion + after);
        setCaret(null);
        field.current.focus();
        requestAnimationFrame(() => field.current?.setSelectionRange(position, position));
    }

    function handleKey(event) {
        if (event.nativeEvent.isComposing || composing)
            return;
        if (query !== null) {
            if (event.key === 'Escape') {
                event.preventDefault();
                setDismissed(token);
                return;
            }
            if (people.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                event.preventDefault();
                const delta = event.key === 'ArrowDown' ? 1 : -1;
                setHighlight({ token, index: (active + delta + people.length) % people.length });
                return;
            }
            if (active >= 0 && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
                event.preventDefault();
                choose(people[active]);
                return;
            }
            if (!current && event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                return;
            }
        }
        if (editing && event.key === 'Escape' && !sending) {
            event.preventDefault();
            cancelEdit();
            return;
        }
        if (!editing && editLast && !draft && !photos.length && !sending && event.key === 'ArrowUp' && !event.repeat &&
            !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            editLast();
            return;
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.repeat)
            void submit(event);
    }

    return <form ref={ref} className="composer" onSubmit={submit} onPaste={paste}>
        {feedback && <Notice onDismiss={dismiss}>{feedback}</Notice>}
        {editing && <div className="composer-editing">
            <span>Editing message</span>
            <IconButton icon={X} label="Cancel edit" disabled={sending} onClick={() => {
                cancelEdit();
                field.current.focus();
            }} />
        </div>}
        {!editing && photos.length > 0 && <ul className="composer-photos" aria-label="Attached photos">
            {photos.map(({ id, file }) => <PhotoPreview key={id} file={file} sending={sending}
                remove={() => setPhotos(photos.filter(photo => photo.id !== id))} />)}
        </ul>}
        <div className="composer-box">
            {query !== null && <div className="mention-popup">
                <ul ref={list} id={listId} role="listbox" aria-label="People you can mention">
                    {people.map((person, index) => <li role="option" id={optionId(index)} key={person.id}
                        aria-selected={index === active} onMouseDown={event => event.preventDefault()}
                        onClick={() => choose(person)}>
                        <Avatar name={person.name} profile={person} />
                        <bdi>{person.name}</bdi>
                        <bdi className="mention-username">@{person.username}</bdi>
                        {!person.inChannel && <span className="mention-context">Outside channel</span>}
                    </li>)}
                </ul>
                {!people.length && <p role="status">{current?.error || (current ? 'No matching people.' : 'Finding people…')}</p>}
            </div>}
            {!editing && <>
                <input ref={picker} type="file" accept="image/*" multiple hidden onChange={event => {
                    attach(event.target.files);
                    event.target.value = '';
                    field.current.focus();
                }} />
                <IconButton icon={Plus} label="Attach photos" className="attach-button" disabled={!canAttach}
                    onClick={() => picker.current.click()} />
            </>}
            <textarea ref={field} dir="auto" aria-label={editing ? 'Edit message' : root ? 'Reply' : 'Message'}
                aria-autocomplete="list" aria-controls={query !== null ? listId : undefined}
                aria-activedescendant={active >= 0 ? optionId(active) : undefined}
                maxLength={12000} readOnly={Boolean(editing && sending)}
                placeholder={editing ? 'Edit message…' : root ? 'Type a reply…' : 'Type a message…'} value={draft}
                onFocus={updateCaret} onSelect={updateCaret} onBlur={() => { setCaret(null); setDismissed(null); }}
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={event => { setComposing(false); updateCaret(event); }}
                onChange={event => {
                    setDraft(event.target.value);
                    setDismissed(null);
                    setHighlight(null);
                    updateCaret(event);
                }} onKeyDown={handleKey} />
            <button type="submit" className="send-button" aria-label={editing ? 'Save edit' : root ? 'Send reply' : 'Send message'}
                title={editing ? 'Save edit · Esc to cancel' : sending ? 'Sending…' : 'Send · Shift+Enter for a new line'}
                disabled={sending || (!draft.trim() && (editing || !photos.length)) || blocked}>
                {editing ? <Check size={18} aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
            </button>
        </div>
    </form>;
}
