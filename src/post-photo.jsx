import { useEffect, useState } from 'react';

import { Dialog, Notice, rpc, useMattermostImage } from './shared.jsx';

function PhotoViewer({ photo, close }) {
    const [src, setSrc] = useState('');
    const [error, setError] = useState('');
    const [actualSize, setActualSize] = useState(false);

    useEffect(() => {
        let active = true;
        let url;
        rpc('photoOriginal', photo.id).then(({ bytes, type }) => {
            if (!active)
                return;
            url = URL.createObjectURL(new Blob([bytes], { type }));
            setSrc(url);
        }).catch(error => {
            if (active)
                setError(error.message);
        });
        return () => {
            active = false;
            if (url)
                URL.revokeObjectURL(url);
        };
    }, [photo.id]);

    return <Dialog label={photo.name} onClose={close} className="photo-viewer" closeOnBackdrop>
        {error ? <Notice>{error}</Notice> : src ? <>
            <button type="button" className="photo-viewer-size" onClick={() => setActualSize(!actualSize)}>
                {actualSize ? 'Fit to window' : 'Actual size'}
            </button>
            <div className={`photo-viewer-image${actualSize ? ' actual-size' : ''}`}>
                <img src={src} alt={photo.name} onError={() => setError('This photo could not be displayed.')} />
            </div>
        </> : <p role="status">Loading photo…</p>}
    </Dialog>;
}

export function PostPhoto({ photo }) {
    const src = useMattermostImage('photoPreview', photo.id);
    const [broken, setBroken] = useState(false);
    const [open, setOpen] = useState(false);
    return <li className="post-photo">
        <button type="button" aria-label={`Open ${photo.name}`} title={`Open ${photo.name}`} onClick={() => setOpen(true)}>
            {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <bdi>{photo.name}</bdi>}
        </button>
        {open && <PhotoViewer photo={photo} close={() => setOpen(false)} />}
    </li>;
}
