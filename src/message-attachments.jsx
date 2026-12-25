import { Markdown, MessageLink } from './markdown.jsx';

export function MessageAttachments({ attachments, onTag, readOnly }) {
    const markdown = value => <Markdown onTag={onTag} localOnly={readOnly}>{value}</Markdown>;
    return attachments.map((attachment, index) => {
        const { author, pretext, title, titleLink, text, fallback, footer, color, fields } = attachment;
        return <section key={index} className="message-attachment"
            style={color ? { borderInlineStartColor: color } : undefined}>
            {pretext && markdown(pretext)}
            {author && <bdi className="message-attachment-meta">{author}</bdi>}
            {title && <strong className="message-attachment-title" dir="auto">
                <MessageLink href={titleLink}>{title}</MessageLink>
            </strong>}
            {text && markdown(text)}
            {fields.length > 0 && <dl className="message-attachment-fields">
                {fields.map((field, fieldIndex) => <div key={fieldIndex} className={field.short ? 'short' : undefined}>
                    {field.title && <dt dir="auto">{field.title}</dt>}
                    <dd>{markdown(field.value)}</dd>
                </div>)}
            </dl>}
            {footer && <bdi className="message-attachment-meta">{footer}</bdi>}
            {!author && !pretext && !title && !text && !footer && fields.length === 0 &&
                (fallback ? markdown(fallback) : <span className="attachment-label">Attachment</span>)}
        </section>;
    });
}
