import { TriangleAlert, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const channelName = channel => channel.display_name || channel.name;

export async function rpc(operation, ...args) {
    if (!window.mattermost)
        throw new Error('Open the desktop app to connect to Mattermost.');
    const result = await window.mattermost[operation](...args);
    if (result.error)
        throw new Error(result.error);
    return result.data;
}

export function useMattermostImage(operation, key, version) {
    const [result, setResult] = useState(null);
    useEffect(() => {
        if (!key)
            return;
        let active = true;
        rpc(operation, key).then(src => {
            if (active)
                setResult({ key, version, src });
        }).catch(() => {});
        return () => { active = false; };
    }, [operation, key, version]);
    return result?.key === key && result?.version === version ? result?.src : null;
}

export function Avatar({ name, profile }) {
    const initials = name?.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase();
    const seed = Array.from(name || '').reduce((sum, letter) => sum + letter.codePointAt(0), 0);
    const src = useMattermostImage('profileImage', profile?.id, profile?.imageVersion);
    const [broken, setBroken] = useState(null);
    return <span aria-hidden="true" className={`avatar avatar-${seed % 5}`}>
        {src && broken !== src ? <img src={src} alt="" onError={() => setBroken(src)} /> : initials || '?'}
    </span>;
}

export function Dialog({ label, onClose, children, busy = false, className = '', closeOnBackdrop = false }) {
    const dialog = useRef(null);
    useLayoutEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => element.close();
    }, []);
    return <dialog ref={dialog} className={`chat-dialog ${className}`} aria-label={label} aria-busy={busy || undefined}
        onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
        onClick={event => { if (closeOnBackdrop && !busy && event.target === event.currentTarget) onClose(); }}>
        <header><h2><bdi>{label}</bdi></h2><IconButton icon={X} label="Close dialog" onClick={onClose} disabled={busy} /></header>
        {children}
    </dialog>;
}

export function IconButton({ icon: Icon, label, className = '', ...props }) {
    return <button type="button" className={`icon-button ${className}`} title={label} aria-label={label} {...props}>
        <Icon size={17} aria-hidden="true" />
    </button>;
}

export function Notice({ children, onDismiss }) {
    return <div className="notice" role="status">
        <TriangleAlert size={16} aria-hidden="true" />
        <span>{children}</span>
        {onDismiss && <button type="button" onClick={onDismiss}>Dismiss</button>}
    </div>;
}
