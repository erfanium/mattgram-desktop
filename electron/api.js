import { MAX_PHOTO_BYTES } from './photo-attachments.js';

const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon', 'image/vnd.microsoft.icon'];

export class MattermostError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function serverUrl(value) {
    try {
        const uri = new URL(value.trim());
        if (uri.protocol !== 'https:' || uri.username || uri.password || uri.search || uri.hash)
            throw new Error();
        return uri.href.replace(/\/+$/, '');
    } catch {
        throw new Error('Enter an HTTPS Mattermost server URL.');
    }
}

export class Mattermost {
    #fetch;
    #server;
    #token;

    constructor(fetch, server, token = null) {
        this.#fetch = fetch;
        this.#server = serverUrl(server);
        this.#token = token;
    }

    get server() {
        return this.#server;
    }

    async #request(path, { method = 'GET', body, signal, timeout = 20_000 } = {}) {
        const headers = { Accept: 'application/json' };
        if (this.#token)
            headers.Authorization = `Bearer ${this.#token}`;
        const multipart = body instanceof FormData;
        if (body !== undefined && !multipart)
            headers['Content-Type'] = 'application/json';

        const response = await this.#fetch(`${this.#server}/api/v4${path}`, {
            method, headers, body: multipart ? body : JSON.stringify(body), redirect: 'error',
            credentials: 'omit', signal: signal
                ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
        });
        const { status } = response;
        const data = await response.json().catch(() => null);
        if (!response.ok)
            throw new MattermostError(status, data?.message || `Mattermost returned HTTP ${status}.`);
        if (data === null)
            throw new Error('The server did not return a Mattermost API response.');

        return { data, headers: response.headers };
    }

    async signIn(login, password) {
        const { data, headers } = await this.#request('/users/login', {
            method: 'POST',
            body: { login_id: login, password },
        });
        this.#token = headers.get('Token');
        if (!this.#token)
            throw new Error('Mattermost did not return a session token.');
        return { user: data, session: { server: this.#server, token: this.#token } };
    }

    async currentUser() {
        return (await this.#request('/users/me')).data;
    }

    async signOut() {
        try {
            await this.#request('/users/logout', { method: 'POST' });
        } finally {
            this.#token = null;
        }
    }

    async teams() {
        return (await this.#request('/users/me/teams')).data;
    }

    async channels(teamId) {
        const id = encodeURIComponent(teamId);
        const { data } = await this.#request(`/users/me/teams/${id}/channels`);
        return data.filter(channel => ['O', 'P'].includes(channel.type) && !channel.delete_at);
    }

    async categories(userId, teamId) {
        const { data } = await this.#request(
            `/users/${encodeURIComponent(userId)}/teams/${encodeURIComponent(teamId)}/channels/categories`,
        );
        return data;
    }

    async channel(channelId) {
        return (await this.#request(`/channels/${encodeURIComponent(channelId)}`)).data;
    }

    async bookmarks(userId) {
        const { data } = await this.#request(`/users/${encodeURIComponent(userId)}/posts/flagged?page=0&per_page=60`);
        return (data.order ?? []).map(id => data.posts[id]).filter(post => post && !post.delete_at);
    }

    async bookmark(userId, postId, saved) {
        const path = `/users/${encodeURIComponent(userId)}/preferences`;
        await this.#request(saved ? path : `${path}/delete`, {
            method: saved ? 'PUT' : 'POST',
            body: [{ user_id: userId, category: 'flagged_post', name: postId, value: 'true' }],
        });
    }

    async followedThreads(userId, teamId) {
        const { data } = await this.#request(`${threadPath(userId, teamId)}?per_page=60`);
        return (data.threads ?? []).filter(thread => thread.post && !thread.delete_at);
    }

    async followThread(userId, teamId, rootId, following) {
        await this.#request(`${threadPath(userId, teamId, rootId)}/following`, {
            method: following ? 'PUT' : 'DELETE',
        });
    }

    async readThread(userId, teamId, rootId, lastReply) {
        // Mattermost counts mentions at or after the cutoff.
        await this.#request(`${threadPath(userId, teamId, rootId)}/read/${lastReply + 1}`, { method: 'PUT' });
    }

    async directChannels() {
        return (await this.joinedChannels()).filter(channel => ['D', 'G'].includes(channel.type));
    }

    async joinedChannels() {
        const { data } = await this.#request('/users/me/channels');
        return data.filter(channel => !channel.delete_at);
    }

    async channelMemberships(userId, teamId) {
        const { data } = await this.#request(`/users/${encodeURIComponent(userId)}/teams/${encodeURIComponent(teamId)}/channels/members`);
        return data ?? [];
    }

    async channelMembership(userId, channelId) {
        return (await this.#request(`/channels/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}`)).data;
    }

    async viewChannel(userId, channelId) {
        await this.#request(`/channels/members/${encodeURIComponent(userId)}/view`, {
            method: 'POST', body: { channel_id: channelId, collapsed_threads_supported: true },
        });
    }

    async userByName(username) {
        const name = encodeURIComponent(username);
        return (await this.#request(`/users/username/${name}`)).data;
    }

    async mentionUsers(channelId, teamId, query) {
        if (teamId) {
            const params = new URLSearchParams({ in_channel: channelId, in_team: teamId, name: query, limit: '25' });
            const { data } = await this.#request(`/users/autocomplete?${params}`);
            return { members: data.users ?? [], others: data.out_of_channel ?? [] };
        }
        const { data } = query
            ? await this.#request('/users/search', {
                method: 'POST', body: { term: query, in_channel_id: channelId, limit: 25 },
            })
            : await this.#request(`/users?${new URLSearchParams({ in_channel: channelId, per_page: '50' })}`);
        return { members: data, others: [] };
    }

    async #imageBytes(path, limit, timeout) {
        const response = await this.#fetch(`${this.#server}/api/v4${path}`, {
            headers: { Authorization: `Bearer ${this.#token}` },
            redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeout),
        });
        const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (!response.ok || !imageTypes.includes(type) || !response.body ||
            Number(response.headers.get('content-length')) > limit) {
            await response.body?.cancel();
            return null;
        }
        const reader = response.body.getReader();
        const chunks = [];
        let bytes = 0;
        while (true) {
            const { value, done } = await reader.read();
            if (done)
                return { type, bytes: Buffer.concat(chunks, bytes) };
            bytes += value.byteLength;
            if (bytes > limit) {
                await reader.cancel();
                return null;
            }
            chunks.push(value);
        }
    }

    async #image(path, limit = 1024 * 1024) {
        const image = await this.#imageBytes(path, limit, 15_000);
        return image ? `data:${image.type};base64,${image.bytes.toString('base64')}` : null;
    }

    profileImage(id, version) {
        return this.#image(`/users/${encodeURIComponent(id)}/image?_=${version}`);
    }

    async photoPreview(id) {
        const path = `/files/${encodeURIComponent(id)}`;
        return await this.#image(`${path}/preview`, 2 * 1024 * 1024).catch(() => null) ||
            this.#image(`${path}/thumbnail`);
    }

    photoOriginal(id) {
        return this.#imageBytes(`/files/${encodeURIComponent(id)}`, MAX_PHOTO_BYTES, 120_000);
    }

    async fileInfo(id) {
        return (await this.#request(`/files/${encodeURIComponent(id)}/info`)).data;
    }

    async downloadFile(id, limit = 200 * 1024 * 1024) {
        const response = await this.#fetch(`${this.#server}/api/v4/files/${encodeURIComponent(id)}?download=1`, {
            headers: { Authorization: `Bearer ${this.#token}` },
            redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(300_000),
        });
        if (!response.ok || Number(response.headers.get('content-length')) > limit) {
            await response.body?.cancel();
            throw new Error('The file could not be downloaded.');
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > limit)
            throw new Error('The file is too large to download.');
        return bytes;
    }

    async emojiImage(name) {
        const { data } = await this.#request(`/emoji/name/${encodeURIComponent(name)}`);
        return this.#image(`/emoji/${encodeURIComponent(data.id)}/image`);
    }

    async customEmoji(term) {
        const { data } = term
            ? await this.#request('/emoji/search', { method: 'POST', body: { term } })
            : await this.#request('/emoji?page=0&per_page=48&sort=name');
        return data.slice(0, 48).map(emoji => emoji.name);
    }

    async reactions(postId) {
        return (await this.#request(`/posts/${encodeURIComponent(postId)}/reactions`)).data;
    }

    async react(userId, postId, emoji, add) {
        if (add) {
            await this.#request('/reactions', {
                method: 'POST', body: { user_id: userId, post_id: postId, emoji_name: emoji },
            });
        } else {
            await this.#request(`/users/${encodeURIComponent(userId)}/posts/${encodeURIComponent(postId)}/reactions/${encodeURIComponent(emoji)}`, {
                method: 'DELETE',
            });
        }
    }

    async searchTag(teamId, tag) {
        const { data } = await this.#request(`/teams/${encodeURIComponent(teamId)}/posts/search`, {
            method: 'POST', body: { terms: tag, is_or_search: false, page: 0, per_page: 40 },
        });
        return (data.order ?? []).slice(0, 40).map(id => data.posts[id]).filter(post => post && !post.delete_at);
    }

    async directChannel(userId, otherId) {
        return (await this.#request('/channels/direct', {
            method: 'POST', body: [userId, otherId],
        })).data;
    }

    async posts(channelId) {
        const id = encodeURIComponent(channelId);
        const { data } = await this.#request(
            `/channels/${id}/posts?page=0&per_page=50&collapsedThreads=true`,
        );
        return data.order.map(postId => data.posts[postId]).filter(post => post && !post.root_id && !post.delete_at).reverse();
    }

    async pinnedPosts(channelId) {
        const { data } = await this.#request(`/channels/${encodeURIComponent(channelId)}/pinned`);
        return (data.order ?? []).map(id => data.posts[id]).filter(post => post && !post.delete_at && post.is_pinned !== false)
            .sort((a, b) => a.create_at - b.create_at || a.id.localeCompare(b.id));
    }

    async pinPost(postId, pinned) {
        await this.#request(`/posts/${encodeURIComponent(postId)}/${pinned ? 'pin' : 'unpin'}`, { method: 'POST' });
    }

    async history(channelId, { before, since, signal }) {
        const params = new URLSearchParams({ skipFetchThreads: 'true' });
        if (!since)
            params.set('per_page', '100');
        if (before)
            params.set('before', before);
        if (since)
            params.set('since', String(since));
        const { data, headers } = await this.#request(
            `/channels/${encodeURIComponent(channelId)}/posts?${params}`, { signal },
        );
        const ordered = (data.order ?? []).map(id => data.posts[id]).filter(Boolean);
        return {
            posts: since ? Object.values(data.posts ?? {}) : ordered,
            count: ordered.length,
            cursor: ordered.at(-1)?.id,
            serverTime: Date.parse(headers.get('Date')) || Date.now(),
        };
    }

    async post(postId) {
        return (await this.#request(`/posts/${encodeURIComponent(postId)}`)).data;
    }

    async postsAround(channelId, post) {
        const path = `/channels/${encodeURIComponent(channelId)}/posts?per_page=24&collapsedThreads=true`;
        const cursor = encodeURIComponent(post.id);
        const pages = await Promise.all(['before', 'after'].map(async direction => {
            const { data } = await this.#request(`${path}&${direction}=${cursor}`);
            return (data.order ?? []).map(id => data.posts[id]);
        }));
        return [...new Map([...pages.flat(), post].filter(item => item && !item.root_id && !item.delete_at)
            .map(item => [item.id, item])).values()].sort((a, b) => a.create_at - b.create_at || a.id.localeCompare(b.id));
    }

    async latestPost(channelId) {
        const id = encodeURIComponent(channelId);
        const { data } = await this.#request(`/channels/${id}/posts?page=0&per_page=1&skipFetchThreads=true`);
        return (data.order ?? []).map(postId => data.posts[postId]).find(post => post && !post.delete_at) ?? null;
    }

    async thread(rootId) {
        const id = encodeURIComponent(rootId);
        const { data } = await this.#request(
            `/posts/${id}/thread?collapsedThreads=true&direction=up&perPage=50`,
        );
        const root = data.posts[rootId];
        if (!root || root.delete_at)
            throw new Error('The original message is unavailable.');
        const replies = data.order.map(postId => data.posts[postId])
            .filter(post => post?.root_id === rootId && !post.delete_at)
            .sort((left, right) => left.create_at - right.create_at || left.id.localeCompare(right.id));
        return [root, ...replies];
    }

    async users(ids) {
        return (await this.#request('/users/ids', { method: 'POST', body: ids })).data;
    }

    async uploadPhotos(channelId, photos) {
        const body = new FormData();
        body.append('channel_id', channelId);
        for (const { name, type, bytes } of photos)
            body.append('files', new Blob([bytes], { type }), name);
        const { data } = await this.#request('/files', { method: 'POST', body, timeout: 120_000 });
        const ids = data.file_infos?.map(info => info.id);
        if (ids?.length !== photos.length || ids.some(id => typeof id !== 'string' || !id))
            throw new Error('Mattermost did not upload all of the photos.');
        return ids;
    }

    async send(channelId, message, rootId, fileIds = []) {
        const body = { channel_id: channelId, message };
        if (rootId)
            body.root_id = rootId;
        if (fileIds.length)
            body.file_ids = fileIds;
        return (await this.#request('/posts', {
            method: 'POST', body,
        })).data;
    }

    async editPost(postId, message) {
        return (await this.#request(`/posts/${encodeURIComponent(postId)}/patch`, {
            method: 'PUT', body: { message },
        })).data;
    }

    async deletePost(postId) {
        await this.#request(`/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
    }
}

function threadPath(userId, teamId, rootId) {
    const base = `/users/${encodeURIComponent(userId)}/teams/${encodeURIComponent(teamId)}/threads`;
    return rootId ? `${base}/${encodeURIComponent(rootId)}` : base;
}
