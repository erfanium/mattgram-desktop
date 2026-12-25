import { createHash } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';

import { postAttachments } from './post-attachments.js';
import { documentFiles } from './post-files.js';

const refreshInterval = 60_000;
const reconcileInterval = 7 * 24 * 60 * 60_000;
const initialHistory = { cursor: null, started: 0, since: 0, checked: 0, completed: 0 };

function cachePath(userData, { server, token }) {
    const key = createHash('sha256').update(`${server}\n${token}`).digest('hex');
    return join(userData, 'search', key);
}

export function clearSearchCache(userData, session) {
    return rm(cachePath(userData, session), { recursive: true, force: true });
}

function indexPosts(posts) {
    return posts.filter(post => post.channel_id && (post.delete_at ||
        (post.type !== 'burn_on_read' && !post.props?.expire_at)))
        .map(post => ({
            id: post.id, channelId: post.channel_id, rootId: post.root_id || '', message: post.message ?? '',
            authorId: post.user_id,
            attachments: postAttachments(post),
            documents: documentFiles(post),
            created: post.create_at, modified: post.update_at || post.create_at, deleted: Boolean(post.delete_at),
        }));
}

export class LocalSearch {
    #worker;
    #ready;
    #failure;
    #pending = new Map();
    #sequence = 0;
    #abort = new AbortController();
    #directory;
    #loaded = false;
    #channels = new Map();
    #opened;
    #refreshAt = 0;
    #rateLimitedUntil = 0;
    #warning = '';
    #revision = 0;
    #reindex = null;
    #reindexDirectoryReady = false;
    #excluded = new Set();
    #settingsLoaded = false;
    #settingsReady = Promise.withResolvers();

    constructor(userData, session, api, loadDirectory) {
        this.#directory = session ? cachePath(userData, session) : null;
        this.#ready = this.#startWorker().catch(error => this.#fail(error));
        void this.#run(api, loadDirectory).catch(error => {
            if (!this.#abort.signal.aborted)
                this.#fail(error);
        });
    }

    async #startWorker() {
        if (this.#directory)
            await mkdir(this.#directory, { recursive: true, mode: 0o700 });
        this.#abort.signal.throwIfAborted();
        this.#worker = new Worker(new URL('./search-index.js', import.meta.url), {
            workerData: { filename: this.#directory ? join(this.#directory, 'index.sqlite') : ':memory:' },
        });
        this.#worker.on('message', ({ id, data, error }) => {
            const pending = this.#pending.get(id);
            this.#pending.delete(id);
            if (error)
                pending?.reject(new Error(error));
            else
                pending?.resolve(data);
        });
        this.#worker.on('error', error => this.#fail(error));
        this.#worker.on('exit', () => {
            if (!this.#abort.signal.aborted)
                this.#fail(new Error('The search index stopped.'));
        });
    }

    #fail(error) {
        this.#failure = error;
        for (const { reject } of this.#pending.values())
            reject(error);
        this.#pending.clear();
    }

    async #call(operation, ...args) {
        await this.#ready;
        this.#abort.signal.throwIfAborted();
        if (this.#failure)
            throw this.#failure;
        return new Promise((resolve, reject) => {
            const id = ++this.#sequence;
            this.#pending.set(id, { resolve, reject });
            this.#worker.postMessage({ id, operation, args });
        });
    }

    async close() {
        this.#abort.abort();
        this.#settingsReady.resolve();
        this.#fail(new Error('The search session ended.'));
        await this.#ready;
        await this.#worker?.terminate();
        if (this.#directory)
            await rm(this.#directory, { recursive: true, force: true });
    }

    refresh() {
        this.#refreshAt = 0;
    }

    #setExcluded(ids) {
        const next = new Set(ids);
        for (const id of new Set([...this.#excluded, ...next])) {
            if (next.has(id) !== this.#excluded.has(id) && this.#channels.has(id))
                this.#channels.set(id, { ...initialHistory, id, served: 0, retryAt: 0 });
        }
        this.#excluded = next;
    }

    async messageIndexExclusions(entries) {
        const excluded = await this.#call('messageIndexExclusions', entries);
        this.#setExcluded(excluded);
        this.#settingsLoaded = true;
        this.#revision++;
        this.#settingsReady.resolve();
    }

    async posts(posts) {
        if (!this.#settingsLoaded)
            return;
        const documents = indexPosts(posts.filter(post => !this.#excluded.has(post.channel_id)));
        if (!documents.length)
            return;
        await this.#call('posts', documents);
        this.#revision++;
    }

    async openConversation(id, posts) {
        if (this.#excluded.has(id))
            return;
        const opened = { id, needsSync: true };
        this.#opened = opened;
        if (!this.#channels.has(id)) {
            opened.posts = posts;
            this.refresh();
        }
        await this.posts(posts);
    }

    async delete(id) {
        await this.#call('delete', id);
        this.#revision++;
    }

    #historyStatus() {
        const channels = [...this.#channels.values()].filter(state => !this.#excluded.has(state.id));
        return {
            indexing: !this.#loaded || channels.some(state => !state.since || state.cursor),
            warning: this.#warning || (channels.some(state => state.retryAt > Date.now())
                ? 'Some conversations haven’t synced yet. Retrying in the background.' : ''),
        };
    }

    async search(query, previousRevision) {
        const revision = this.#revision;
        return {
            revision,
            reindex: this.#reindex,
            ...this.#historyStatus(),
            results: query === null || previousRevision === revision ? null
                : this.#settingsLoaded ? await this.#call('search', query) : [],
        };
    }

    async files(limit) {
        const rows = this.#settingsLoaded ? await this.#call('files', limit + 1) : [];
        return { posts: rows.slice(0, limit), hasMore: rows.length > limit, ...this.#historyStatus() };
    }

    reindex() {
        if (this.#failure)
            throw this.#failure;
        if (this.#reindex !== 'queued' && this.#reindex !== 'running')
            this.#reindex = 'queued';
        return this.#reindex;
    }

    context(id) {
        return this.#settingsLoaded ? this.#call('context', id) : null;
    }

    profiles(profiles) {
        return this.#call('profiles', profiles);
    }

    async dmAliases(entries) {
        await this.#call('dmAliases', entries);
        this.#revision++;
    }

    async #syncChannel(api, state, immediate) {
        const now = Date.now();
        const expired = state.completed && now - state.completed >= reconcileInterval;
        const incremental = state.since && !expired && (immediate || now - state.checked >= refreshInterval);
        const cursor = expired ? null : state.cursor;
        const page = await api.history(state.id, {
            before: incremental ? null : cursor, since: incremental ? state.since : null, signal: this.#abort.signal,
        });
        if (this.#channels.get(state.id) !== state)
            return null;
        const watermark = Math.max(1, page.serverTime - 5_000);
        const next = { ...state, retryAt: 0 };
        let seen = 0;
        let reconcile = false;
        if (incremental) {
            next.since = Math.max(state.since, watermark);
            next.checked = now;
            // A saturated delta cannot prove that it included every change.
            if (page.count >= 1000) {
                Object.assign(next, initialHistory);
            }
        } else {
            seen = cursor ? state.started : page.serverTime;
            if (cursor && page.cursor === cursor)
                throw new Error('Mattermost returned the same history page twice.');
            next.cursor = page.cursor ?? null;
            next.started = next.cursor ? seen : 0;
            if (!cursor) {
                next.since = watermark;
                next.checked = now;
                next.completed = 0;
            }
            if (!next.cursor) {
                next.completed = now;
                reconcile = true;
            }
        }
        await this.#call('history', state.id, indexPosts(page.posts), next, seen, reconcile);
        if (page.posts.length || reconcile)
            this.#revision++;
        return next;
    }

    async #run(api, loadDirectory) {
        const { signal } = this.#abort;
        await this.#settingsReady.promise;
        while (!signal.aborted) {
            if (this.#reindex === 'queued') {
                this.#reindex = 'running';
                this.#reindexDirectoryReady = false;
                try {
                    await this.#call('reindex');
                    this.#channels = new Map([...this.#channels.keys()].map(id => [id, {
                        ...initialHistory, id, served: 0, retryAt: 0,
                    }]));
                    this.refresh();
                    this.#revision++;
                } catch {
                    this.#reindex = 'failed';
                }
            }
            const now = Date.now();
            if (now >= this.#rateLimitedUntil && now >= this.#refreshAt) {
                this.#refreshAt = now + refreshInterval;
                try {
                    const directory = await loadDirectory();
                    const history = await this.#call('directory', directory.channels, directory.categories,
                        directory.teams, directory.categoryTeams);
                    const byId = new Map(history.map(state => [state.id, state]));
                    this.#channels = new Map(directory.channels.map(({ id }) => [id, {
                        ...initialHistory, ...byId.get(id), id, served: this.#channels.get(id)?.served ?? 0,
                        retryAt: this.#channels.get(id)?.retryAt ?? 0,
                    }]));
                    const opened = this.#opened;
                    if (opened?.posts && this.#channels.has(opened.id)) {
                        await this.posts(opened.posts);
                        delete opened.posts;
                    }
                    this.#warning = directory.categoryTeams.length === directory.teams.length
                        ? '' : 'Some channel groups haven’t synced yet.';
                    this.#loaded = true;
                    this.#reindexDirectoryReady = directory.categoryTeams.length === directory.teams.length;
                    this.#revision++;
                } catch (error) {
                    this.#warning = 'Couldn’t sync the conversation list. Search is using the local index.';
                    if (error.status === 429)
                        this.#rateLimitedUntil = now + 15_000;
                }
            }

            const opened = this.#opened;
            const priority = state => opened?.id === state.id;
            const batch = now < this.#rateLimitedUntil ? [] : [...this.#channels.values()]
                .filter(state => !this.#excluded.has(state.id) && !(state.retryAt > now) &&
                    ((priority(state) && opened.needsSync) || !state.since || state.cursor ||
                    now - state.checked >= refreshInterval || now - state.completed >= reconcileInterval))
                .sort((a, b) => Number(priority(b)) - Number(priority(a)) ||
                    Number(Boolean(a.since)) - Number(Boolean(b.since)) || a.served - b.served)
                .slice(0, 2);
            await Promise.all(batch.map(async state => {
                try {
                    const next = await this.#syncChannel(api, state, priority(state) && opened.needsSync);
                    if (!next || this.#channels.get(state.id) !== state)
                        return;
                    this.#channels.set(state.id, { ...next, served: now });
                    if (priority(state))
                        opened.needsSync = false;
                } catch (error) {
                    if (this.#channels.get(state.id) === state)
                        this.#channels.set(state.id, { ...state, served: now, retryAt: now + 20_000 });
                    if (error.status === 429)
                        this.#rateLimitedUntil = now + 15_000;
                }
            }));
            if (this.#failure)
                throw this.#failure;
            if (this.#reindex === 'running' && this.#reindexDirectoryReady &&
                [...this.#channels.values()].every(state => this.#excluded.has(state.id) || (state.completed && !state.cursor)))
                this.#reindex = 'complete';
            await delay(batch.length ? 250 : 1_000, undefined, { signal });
        }
    }
}
