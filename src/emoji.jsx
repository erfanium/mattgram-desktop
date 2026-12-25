import shortcodes from 'emojibase-data/en/shortcodes/iamcal.json';
import { useEffect, useState } from 'react';

import { rpc, useMattermostImage } from './shared.jsx';

const tones = ['light', 'medium_light', 'medium', 'medium_dark', 'dark'];
const glyphs = new Map();
export const standardEmoji = [];
export const emojiShortcode = String.raw`:[a-zA-Z0-9_+-]{1,64}:`;

function register(aliases, glyph) {
    for (const alias of aliases)
        glyphs.set(alias, glyph);
    standardEmoji.push({ name: aliases[0], aliases });
}

for (const [codepoints, names] of Object.entries(shortcodes)) {
    const aliases = [names].flat();
    const glyph = String.fromCodePoint(...codepoints.split('-').map(code => Number.parseInt(code, 16)));
    const needsVariationSelector = /^[\p{Emoji}--\p{Emoji_Presentation}]$/v.test(glyph);
    register(aliases, needsVariationSelector ? `${glyph}\uFE0F` : glyph);
    if (!/^\p{Emoji_Modifier_Base}/u.test(glyph))
        continue;
    for (const [index, tone] of tones.entries()) {
        const modifier = String.fromCodePoint(0x1F3FB + index);
        const variant = glyph.replace(/^(\p{Emoji_Modifier_Base})\uFE0F?/u, `$1${modifier}`);
        register(aliases.map(alias => `${alias}_${tone}_skin_tone`), variant);
    }
}

export function replaceStandardEmoji(text) {
    return text.replace(new RegExp(emojiShortcode, 'g'), token => glyphs.get(token.slice(1, -1)) ?? token);
}

function CustomEmoji({ name }) {
    const src = useMattermostImage('emojiImage', name);
    return src ? <img className="chat-emoji-image" src={src} alt={`:${name}:`} /> : `:${name}:`;
}

export function Emoji({ name, decorative = false, localOnly = false }) {
    return <span className="chat-emoji" title={decorative ? undefined : `:${name}:`}
        aria-hidden={decorative || undefined}>
        {glyphs.get(name) ?? (localOnly ? `:${name}:` : <CustomEmoji name={name} />)}
    </span>;
}

export const favoriteEmoji = ['+1', 'heart', 'joy', 'tada', 'eyes', 'white_check_mark', 'fire', 'pray'];

export function EmojiChoices({ onPick, selected }) {
    const [search, setSearch] = useState('');
    const [custom, setCustom] = useState(null);
    const query = search.trim().toLowerCase().replace(/^:|:$/g, '');
    const matching = query ? standardEmoji.filter(({ aliases }) => aliases.some(alias => alias.includes(query))) : [];
    const visible = query
        ? matching.sort((left, right) => Number(right.aliases.includes(query)) - Number(left.aliases.includes(query)))
            .slice(0, 48).map(({ name }) => name)
        : selected ? [selected, ...favoriteEmoji] : favoriteEmoji;
    const customNames = custom?.query === query ? custom.names : [];
    useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            rpc('customEmoji', query).then(names => {
                if (active)
                    setCustom({ query, names });
            }).catch(() => {
                if (active)
                    setCustom({ query, names: [] });
            });
        }, query ? 180 : 0);
        return () => { active = false; clearTimeout(timer); };
    }, [query]);
    const names = [...new Set([...visible, ...customNames])];
    return <>
        <input className="dialog-search" type="search" autoFocus aria-label="Search emoji"
            placeholder="Search emoji by name" maxLength={64} value={search} onChange={event => setSearch(event.target.value)} />
        <div className="emoji-grid">
            {names.map(name => <button type="button" key={name} aria-label={`:${name}:`} title={`:${name}:`}
                aria-pressed={selected ? selected === name : undefined} onClick={() => onPick(name)}>
                <Emoji name={name} decorative />
            </button>)}
        </div>
        {!names.length && <p className="timeline-status">{custom?.query === query ? 'No matching emoji.' : 'Searching…'}</p>}
    </>;
}
