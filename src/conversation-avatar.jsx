import { Hash, LockKeyhole, Users } from 'lucide-react';

import { ChannelDecoration, suggestedChannelIcon } from './channel-icons.jsx';
import { Avatar, channelName } from './shared.jsx';

function ChannelIcon({ channel, size = 18 }) {
    if (channel.type === 'D')
        return <Avatar name={channelName(channel)} profile={channel.peer} />;
    const Icon = channel.type === 'G' ? Users : channel.type === 'P' ? LockKeyhole : Hash;
    return <Icon size={size} aria-hidden="true" />;
}

export function ConversationAvatar({ channel, value, onEdit }) {
    const decoration = value ?? suggestedChannelIcon(channel);
    const content = decoration ? <>
        <ChannelDecoration value={decoration} />
        {channel.type === 'P' && <LockKeyhole className="channel-icon-private" size={12}
            role="img" aria-label="Private channel" />}
    </> : <ChannelIcon channel={channel} />;
    return onEdit ? <button type="button" className="conversation-icon edit-channel-icon"
        aria-label="Change channel icon" title="Change channel icon" onClick={() => onEdit(channel)}>{content}</button>
        : <span className="conversation-icon">{content}</span>;
}
