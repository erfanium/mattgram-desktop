import {
    Activity, Armchair, BadgeCheck, BookOpen, Bug, CalendarDays, ChartNoAxesCombined, ClipboardList,
    Database, FlaskConical, Globe, LayoutDashboard, Megaphone, MessagesSquare, Network, Radar, Rocket,
    Route, Send, Server, ShieldAlert, Smartphone, Sparkles, Wrench,
} from 'lucide-react';
import { useState } from 'react';

import { Emoji, EmojiChoices } from './emoji.jsx';
import { Dialog } from './shared.jsx';

const icons = {
    activity: ['Activity', Activity], announcements: ['Announcements', Megaphone],
    analytics: ['Analytics', ChartNoAxesCombined], android: ['Mobile', Smartphone],
    backend: ['Server', Server], bugs: ['Bug', Bug], calendar: ['Calendar', CalendarDays],
    certification: ['Certification', BadgeCheck], chat: ['Chat', MessagesSquare],
    dashboard: ['Dashboard', LayoutDashboard], database: ['Database', Database],
    docs: ['Documentation', BookOpen], infrastructure: ['Infrastructure', Network],
    integrity: ['Data integrity', ShieldAlert], monitoring: ['Monitoring', Radar],
    release: ['Release', Rocket], reports: ['Reports', ClipboardList],
    roadmap: ['Roadmap', Route], sandbox: ['Testing', FlaskConical],
    sms: ['Messaging', Send], social: ['Lounge', Armchair], ai: ['AI', Sparkles],
    troubleshooting: ['Troubleshooting', Wrench], web: ['Web', Globe],
};

const topics = [
    ['sms', /\bsms\b|پیامک/iu],
    ['announcements', /بولتن|اطلاع.?رسانی|اعلانات|announcements?|bulletin|marketing/iu],
    ['monitoring', /\b(sentry|monitoring|alerts?)\b/iu],
    ['activity', /\buptime\b/iu],
    ['integrity', /\bintegrity\b|مغایرت/iu],
    ['troubleshooting', /(?=.*\b(?:bugs?|debug)\b)(?=.*\b(?:stage|staging|debug)\b)/iu],
    ['bugs', /\b(?:bugs?|errors?|debug)\b/iu],
    ['sandbox', /\b(?:release.*stag(?:e|ing)|test|sandbox)\b/iu],
    ['release', /\b(releases?|deployments?)\b|ریلیز/iu],
    ['certification', /daneshbonyan|دانش.?بنیان/iu],
    ['dashboard', /\badmin panel\b/iu],
    ['analytics', /\banalytics\b|تحلیل داده/iu],
    ['reports', /\breports?\b|گزارش/iu],
    ['docs', /\b(docs|documentation)\b|مستندات/iu],
    ['database', /\b(libsql|sqlite|database)\b/iu],
    ['infrastructure', /\b(infrastructure|infra|devops)\b|زیرساخت/iu],
    ['calendar', /\b(sprint|calendar)\b|اسپرینت/iu],
    ['roadmap', /\broadmap\b|نقشه.?راه/iu],
    ['social', /\boff topic\b|دورهمی/iu],
    ['android', /\b(android|ios|mobile)\b/iu],
    ['backend', /\bback ?end\b/iu],
    ['ai', /\b(ai|llm)\b|هوش مصنوعی/iu],
    ['web', /\b(web|front ?end)\b/iu],
    ['chat', /\b(chat|town square)\b/iu],
];

export function suggestedChannelIcon(channel) {
    if (!['O', 'P'].includes(channel.type))
        return null;
    for (const value of [channel.display_name, channel.name, channel.purpose, channel.header]) {
        const topic = topics.find(([, pattern]) => pattern.test((value || '').replace(/[-_]/gu, ' ')));
        if (topic)
            return `icon:${topic[0]}`;
    }
    return null;
}

export function isChannelDecoration(value) {
    if (typeof value !== 'string' || !/^(icon|emoji):[a-z0-9_+-]{1,64}$/iu.test(value))
        return false;
    const [kind, name] = value.split(':');
    return kind === 'emoji' || (kind === 'icon' && Object.hasOwn(icons, name));
}

export function ChannelDecoration({ value, size = 18 }) {
    const [kind, name] = value.split(':');
    if (kind === 'emoji')
        return <Emoji name={name} decorative />;
    const Icon = icons[name][1];
    return <Icon size={size} aria-hidden="true" />;
}

export function ChannelIconPicker({ channel, value, onPick, onClose }) {
    const [tab, setTab] = useState(value?.startsWith('emoji:') ? 'emoji' : 'icons');
    const suggested = suggestedChannelIcon(channel);
    return <Dialog label="Change channel icon" onClose={onClose}>
        <p className="channel-icon-heading"><bdi>{channel.display_name || channel.name}</bdi></p>
        <div className="channel-icon-toolbar">
            <button type="button" className="subtle-button" aria-pressed={tab === 'icons'}
                onClick={() => setTab('icons')}>Icons</button>
            <button type="button" className="subtle-button" aria-pressed={tab === 'emoji'}
                onClick={() => setTab('emoji')}>Emoji</button>
            <button type="button" className="subtle-button channel-icon-reset" onClick={() => onPick(null)}>
                {suggested && <ChannelDecoration value={suggested} size={14} />} Use default
            </button>
        </div>
        {tab === 'icons' ? <div className="channel-icon-grid" aria-label="Built-in icons">
            {Object.entries(icons).map(([id, [label, Icon]]) => <button key={id} type="button"
                aria-pressed={(value ?? suggested) === `icon:${id}`} onClick={() => onPick(`icon:${id}`)}>
                <Icon size={19} aria-hidden="true" /> {label}
            </button>)}
        </div> : <EmojiChoices selected={value?.startsWith('emoji:') ? value.slice(6) : undefined}
            onPick={name => onPick(`emoji:${name}`)} />}
    </Dialog>;
}
