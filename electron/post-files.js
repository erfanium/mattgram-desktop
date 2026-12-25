import { isPhoto } from './photo-attachments.js';

export function documentFiles(post) {
    if (!post.file_ids?.length)
        return [];
    const ids = new Set(post.file_ids);
    return (post.metadata?.files ?? [])
        .filter(file => ids.has(file.id) && !file.has_preview_image && !isPhoto(file.name, file.mime_type ?? ''))
        .map(file => ({ id: file.id, name: file.name, size: file.size, extension: file.extension }));
}
