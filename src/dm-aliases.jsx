import { useState } from 'react';

import { Dialog, Notice } from './shared.jsx';

export function loadDmAliases(key) {
    try {
        const entries = JSON.parse(localStorage.getItem(key) ?? '[]');
        return new Map(entries.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' &&
            entry[0].length > 0 && entry[0].length <= 100 && Array.isArray(entry[1]) && entry[1].length <= 12 &&
            entry[1].every(label => typeof label === 'string' && label.trim() && label.length <= 80)));
    } catch {
        return new Map();
    }
}

export function DirectSearchAliases({ channel, aliases, onSave, onClose }) {
    const [value, setValue] = useState(aliases.join('\n'));
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function submit(event) {
        event.preventDefault();
        if (busy)
            return;
        const labels = [...new Set(value.split(/[\n,،]+/u).map(label => label.trim()).filter(Boolean))];
        if (labels.length > 12 || labels.some(label => label.length > 80)) {
            setError('Use up to 12 aliases, with at most 80 characters each.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            await onSave(labels);
        } catch (error) {
            setError(error.message);
            setBusy(false);
        }
    }

    return <Dialog label="Search aliases" busy={busy} onClose={onClose}>
        <form className="dm-alias-form" onSubmit={submit}>
            <p><bdi>{channel.display_name || channel.name}</bdi>
                {channel.peer?.username && <> · <bdi>@{channel.peer.username}</bdi></>}</p>
            <label htmlFor="dm-aliases">Alternate names, one per line</label>
            <textarea id="dm-aliases" className="dialog-search" dir="auto" rows={4}
                placeholder="Persian spellings or nicknames" value={value} maxLength={1000}
                autoFocus disabled={busy} onChange={event => setValue(event.target.value)} />
            {error && <Notice>{error}</Notice>}
            <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save aliases'}</button>
        </form>
    </Dialog>;
}
