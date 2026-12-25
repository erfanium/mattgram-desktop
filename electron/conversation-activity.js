const messageTypes = new Set(['O', 'P', 'D', 'G']);
const pollInterval = 4_000;

async function inBatches(items, load) {
    const results = [];
    for (let start = 0; start < items.length; start += 8)
        results.push(...await Promise.all(items.slice(start, start + 8).map(load)));
    return results;
}

function summarize(channel, member, previous) {
    const muted = member?.notify_props?.mark_unread === 'mention';
    return {
        id: channel.id, teamId: channel.team_id || '', type: channel.type,
        lastPostAt: channel.last_post_at || 0,
        lastRootAt: channel.last_root_post_at ?? channel.last_post_at ?? 0,
        total: channel.total_msg_count || 0,
        unread: member ? (muted ? 0 : Math.max(0,
            (channel.total_msg_count_root ?? channel.total_msg_count ?? 0) - (member.msg_count_root ?? member.msg_count ?? 0)))
            : previous?.unread ?? 0,
        mentions: member ? (member.mention_count_root ?? member.mention_count ?? 0) : previous?.mentions ?? 0,
    };
}

export class ConversationActivity {
    #stopped = false;
    #timer;
    #activity = new Map();
    #checked = new Map();
    #baseline = 0;
    #reading = new Set();
    #error = false;
    view = null;

    constructor(api, userId, publish, notify) {
        this.api = api;
        this.userId = userId;
        this.publish = publish;
        this.notify = notify;
        void this.#poll();
    }

    get snapshot() {
        return { channels: [...this.#activity.values()], error: this.#error };
    }

    stop() {
        this.#stopped = true;
        clearTimeout(this.#timer);
    }

    async read(id, through) {
        const activity = this.#activity.get(id);
        if (this.view?.channelId !== id || !activity || through < activity.lastRootAt ||
            !(activity.unread || activity.mentions) || this.#reading.has(id))
            return;
        this.#reading.add(id);
        try {
            await this.api.viewChannel(this.userId, id);
        } finally {
            this.#reading.delete(id);
        }
    }

    async #poll() {
        const started = Date.now();
        try {
            const channels = (await this.api.joinedChannels()).filter(channel => messageTypes.has(channel.type));
            if (this.#stopped)
                return;
            const teams = [...new Set(channels.map(channel => channel.team_id).filter(Boolean))];
            const memberships = await inBatches(teams, team => this.api.channelMemberships(this.userId, team).catch(() => null));
            const members = new Map(memberships.flatMap(list => (list ?? []).map(member => [member.channel_id, member])));
            const missingDirects = channels.filter(channel => !channel.team_id && !members.has(channel.id));
            const directMembers = await inBatches(missingDirects,
                channel => this.api.channelMembership(this.userId, channel.id).catch(() => null));
            for (const member of directMembers.filter(Boolean))
                members.set(member.channel_id, member);
            if (this.#stopped)
                return;
            this.#error = memberships.includes(null) || directMembers.includes(null);
            this.#activity = new Map(channels.map(channel => [
                channel.id, summarize(channel, members.get(channel.id), this.#activity.get(channel.id)),
            ]));
            this.publish(this.snapshot);

            const changed = channels.filter(channel => {
                const previous = this.#checked.get(channel.id);
                return !previous || channel.last_post_at > previous.lastPostAt || channel.total_msg_count > previous.total;
            });
            await inBatches(changed, async channel => {
                const { id, last_post_at: lastPostAt = 0, total_msg_count: total = 0 } = channel;
                const previous = this.#checked.get(id);
                const since = previous?.lastPostAt || this.#baseline;
                const settings = members.get(id)?.notify_props;
                if (since && lastPostAt >= since && settings?.desktop !== 'none' && settings?.mark_unread !== 'mention') {
                    try {
                        // Include the boundary millisecond when multiple posts arrived with the same timestamp.
                        const { posts } = await this.api.history(id, { since: Math.max(1, since - 1) });
                        if (this.#stopped)
                            return;
                        const incoming = posts.filter(post => !post.delete_at && post.create_at <= lastPostAt && (post.create_at > since ||
                            (post.create_at === since && previous?.boundary && !previous.boundary.has(post.id))));
                        const boundary = new Set(posts.filter(post => post.create_at === lastPostAt).map(post => post.id));
                        this.#checked.set(id, { lastPostAt, total, boundary });
                        const others = incoming.filter(post => post.user_id !== this.userId && !post.type?.startsWith('system_'));
                        if (others.length)
                            await this.notify(channel, others);
                        return;
                    } catch {
                        return; // Retry this conversation at the next poll.
                    }
                }
                this.#checked.set(id, { lastPostAt, total });
            });
            if (!this.#baseline)
                this.#baseline = started;
            for (const id of this.#checked.keys()) {
                if (!this.#activity.has(id))
                    this.#checked.delete(id);
            }
        } catch {
            if (!this.#stopped && !this.#error) {
                this.#error = true;
                this.publish(this.snapshot);
            }
        } finally {
            if (!this.#stopped)
                this.#timer = setTimeout(() => void this.#poll(), pollInterval);
        }
    }
}
