import { Children, isValidElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Emoji, emojiShortcode } from './emoji.jsx';
import { rpc } from './shared.jsx';

const tags = String.raw`(?<![\p{L}\p{M}\p{N}_@#])(?:@[\p{L}\p{N}_](?:[\p{L}\p{M}\p{N}_.-]*[\p{L}\p{M}\p{N}_])?|#[\p{L}\p{N}_][\p{L}\p{M}\p{N}_\u200c-]*)`;
const tokens = new RegExp(`${tags}|${emojiShortcode}`, 'gu');
const emojiTokens = new RegExp(emojiShortcode, 'g');
const rtlScript = /\p{Script=Arabic}|\p{Script=Hebrew}|\p{Script=Syriac}|\p{Script=Thaana}|\p{Script=Nko}/u;

function direction(text) {
    const first = text.replace(tokens, '').match(/\p{L}/u)?.[0] ?? text.replace(emojiTokens, '').match(/\p{L}/u)?.[0];
    return first ? (rtlScript.test(first) ? 'rtl' : 'ltr') : undefined;
}

function contentText(children) {
    return Children.toArray(children).map(child => {
        if (typeof child === 'string' || typeof child === 'number')
            return String(child);
        return isValidElement(child) ? contentText(child.props.children) : '';
    }).join('');
}

function remarkChatTokens() {
    function walk(node) {
        if (['link', 'linkReference', 'code', 'inlineCode'].includes(node.type) || !node.children)
            return;
        node.children = node.children.flatMap(child => {
            if (child.type !== 'text') {
                walk(child);
                return [child];
            }
            const parts = [];
            let offset = 0;
            for (const { 0: token, index } of child.value.matchAll(tokens)) {
                if (index > offset)
                    parts.push({ type: 'text', value: child.value.slice(offset, index) });
                parts.push({
                    type: 'chatToken',
                    data: { hName: 'span', hProperties: { 'data-chat-token': token } },
                    children: [{ type: 'text', value: token }],
                });
                offset = index + token.length;
            }
            if (!offset)
                return [child];
            if (offset < child.value.length)
                parts.push({ type: 'text', value: child.value.slice(offset) });
            return parts;
        });
    }
    return walk;
}

function block(Tag) {
    return ({ children, node: _node, ...props }) => (
        <Tag {...props} dir={direction(contentText(children)) || 'rtl'}>{children}</Tag>
    );
}

function safeLink(target) {
    try {
        const url = new URL(target);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch {
        return '';
    }
}

export function MessageLink({ href, children }) {
    href = safeLink(href);
    if (!href)
        return children;
    return <a href={href} onClick={event => {
        event.preventDefault();
        void rpc('openLink', href).catch(() => {});
    }}>{children}</a>;
}

const components = {
    p: block('p'), li: block('li'), ul: block('ul'), ol: block('ol'),
    h1: block('h1'), h2: block('h2'), h3: block('h3'), h4: block('h4'), h5: block('h5'), h6: block('h6'),
    td: block('td'), th: block('th'),
    a: MessageLink,
    img: ({ alt }) => <span className="attachment-label">Image{alt ? `: ${alt}` : ''}</span>,
    code: ({ node: _node, ...props }) => <code dir="ltr" {...props} />,
    pre: ({ node: _node, ...props }) => <pre dir="ltr" {...props} />,
};

export function Markdown({ children, onTag, localOnly = false }) {
    return <div className="markdown">
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkChatTokens]} urlTransform={safeLink}
            components={{ ...components, span: ({ 'data-chat-token': tag, children: label }) => {
                if (!tag)
                    return <span>{label}</span>;
                if (tag.startsWith(':'))
                    return <Emoji name={tag.slice(1, -1)} localOnly={localOnly} />;
                return <bdi dir="auto" className="chat-tag">
                    {tag.startsWith('#') && onTag
                        ? <button type="button" title={`Search for ${tag}`} onClick={() => onTag(tag)}>{label}</button>
                        : label}
                </bdi>;
            } }}>{children}</ReactMarkdown>
    </div>;
}
