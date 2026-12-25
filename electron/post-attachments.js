const text = value => typeof value === 'string' ? value.trim() : '';

export function postAttachments(post) {
    const attachments = post.props?.attachments;
    if (!Array.isArray(attachments))
        return [];
    return attachments.filter(item => item && typeof item === 'object').map(item => ({
        author: text(item.author_name),
        pretext: text(item.pretext),
        title: text(item.title),
        titleLink: text(item.title_link),
        text: text(item.text),
        fallback: text(item.fallback),
        footer: text(item.footer),
        color: /^#[0-9a-f]{6}$/i.test(text(item.color)) ? item.color.trim() : '',
        fields: Array.isArray(item.fields) ? item.fields.filter(field => field && typeof field === 'object')
            .map(field => ({ title: text(field.title), value: text(field.value), short: field.short === true }))
            .filter(field => field.title || field.value) : [],
    }));
}

export function attachmentSummary(attachments) {
    const first = attachments[0];
    return first?.title || first?.fallback || first?.text || first?.pretext || '';
}

export function searchablePostText(message, attachments) {
    return [message, ...attachments.flatMap(item => [
        item.pretext, item.author, item.title, item.text, item.fallback,
        ...item.fields.flatMap(field => [field.title, field.value]), item.footer,
    ])].filter(Boolean).join('\n');
}
