import { Check, Copy, Download, File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileType, FileVideo, Presentation } from 'lucide-react';
import { useEffect, useState } from 'react';

import { IconButton, rpc } from './shared.jsx';

const fileTypes = [
    ['pdf', FileText, 'pdf'],
    ['spreadsheet', FileSpreadsheet, 'xls xlsx xlsm xlsb ods csv tsv numbers'],
    ['document', FileType, 'doc docx docm odt rtf txt pages'],
    ['presentation', Presentation, 'ppt pptx pptm odp key'],
    ['video', FileVideo, 'mp4 m4v mov webm mkv avi wmv mpg mpeg 3gp'],
    ['audio', FileAudio, 'mp3 m4a wav flac ogg oga opus aac wma'],
    ['archive', FileArchive, 'zip rar 7z tar gz tgz bz2 xz'],
    ['code', FileCode, 'js jsx ts tsx py json xml html css sh yml yaml sql'],
    ['image', FileImage, 'png jpg jpeg gif webp avif bmp svg tiff heic'],
];
const fileTypeByExtension = new Map(fileTypes.flatMap(([kind, icon, extensions]) =>
    extensions.split(' ').map(extension => [extension, { kind, icon }])));
const genericType = { kind: 'generic', icon: File };

function formatSize(bytes) {
    if (!(bytes > 0))
        return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const value = bytes / 1024 ** index;
    return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function PostFile({ file, compact }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [downloaded, setDownloaded] = useState(false);
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        let readInitialStatus = true;
        const unsubscribe = window.mattermost?.onFileDownloadChanged(update => {
            if (update.id === file.id) {
                readInitialStatus = false;
                setDownloaded(update.downloaded);
                setCopied(false);
            }
        });
        rpc('fileDownloaded', file.id).then(downloaded => {
            if (readInitialStatus)
                setDownloaded(downloaded);
        }).catch(() => {});
        return () => {
            readInitialStatus = false;
            unsubscribe?.();
        };
    }, [file.id]);

    const run = async operation => {
        setBusy(true);
        setError('');
        setCopied(false);
        try {
            await rpc(operation, file.id);
            if (operation === 'copyFilePath')
                setCopied(true);
        } catch (error) {
            setError(error.message);
        } finally {
            setBusy(false);
        }
    };
    const download = () => run('saveFile');
    const extension = (file.extension || file.name.match(/\.([^.]+)$/u)?.[1] || '').replace(/^\./u, '').toLowerCase();
    const { kind, icon: TypeIcon } = fileTypeByExtension.get(extension) ?? genericType;
    const status = downloaded ? 'Downloaded' : busy ? 'Downloading…' : '';
    const meta = [compact ? '' : extension.toUpperCase(), formatSize(file.size), status].filter(Boolean).join(' · ');
    const Main = compact && !downloaded ? 'div' : 'button';
    const label = `${downloaded ? 'Open' : 'Download'} ${file.name}`;
    const mainAction = Main === 'button'
        ? { type: 'button', onClick: downloaded ? () => run('openDownloadedFile') : download,
            disabled: busy, 'aria-label': label, title: label }
        : {};
    return <li className="post-file">
        <Main className={downloaded ? 'post-file-main post-file-open' : 'post-file-main'} {...mainAction}>
            <span className={`post-file-icon ${kind}`} aria-hidden="true"><TypeIcon size={compact ? 13 : 17} /></span>
            <span className="post-file-text">
                <bdi className="post-file-name" title={Main === 'div' ? file.name : undefined}>{file.name}</bdi>
                <span className="post-file-meta" aria-live="polite">{error || (copied ? `${meta} · Path copied` : meta)}</span>
            </span>
        </Main>
        {downloaded
            ? <IconButton icon={copied ? Check : Copy} label={`Copy path for ${file.name}`} className="post-file-action"
                disabled={busy} onClick={() => run('copyFilePath')} />
            : compact && <IconButton icon={Download} label={`Download ${file.name}`} className="post-file-action"
                disabled={busy} onClick={download} />}
    </li>;
}

export function PostFiles({ files, compact = false }) {
    return <ul className={compact ? 'post-files compact-post-files' : 'post-files'} aria-label="Attachments">
        {files.map(file => <PostFile file={file} compact={compact} key={file.id} />)}
    </ul>;
}
