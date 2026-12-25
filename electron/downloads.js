import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const keyPattern = /--([a-f0-9]{32})(?:\.[a-z0-9]{1,12})?$/iu;

function downloadName(name, key) {
    const clean = String(name || 'file').replace(/[/\\\p{Cc}]/gu, '_').replace(/^[. ]+|[. ]+$/gu, '');
    const extension = clean.match(/\.[a-z0-9]{1,12}$/iu)?.[0] ?? '';
    const stem = extension ? clean.slice(0, -extension.length) : clean;
    return `${Array.from(stem).slice(0, 45).join('') || 'file'}--${key}${extension}`;
}

export class Downloads {
    #directory;
    #listing;
    #pending = new Map();

    constructor(directory) {
        this.#directory = directory;
    }

    #key(api, accountId, id) {
        return createHash('sha256').update(JSON.stringify([api.server, accountId, id])).digest('hex').slice(0, 32);
    }

    async #paths() {
        const entries = await readdir(this.#directory, { withFileTypes: true }).catch(error => {
            if (error.code !== 'ENOENT')
                throw error;
            return [];
        });
        const paths = new Map();
        for (const entry of entries) {
            const key = entry.isFile() && entry.name.match(keyPattern)?.[1];
            if (key)
                paths.set(key, join(this.#directory, entry.name));
        }
        return paths;
    }

    async #path(key) {
        this.#listing ??= this.#paths().finally(() => { this.#listing = undefined; });
        return (await this.#listing).get(key) ?? null;
    }

    path(api, accountId, id) {
        return this.#path(this.#key(api, accountId, id));
    }

    save(api, accountId, id) {
        const key = this.#key(api, accountId, id);
        if (!this.#pending.has(key)) {
            const promise = this.#save(api, id, key).finally(() => this.#pending.delete(key));
            this.#pending.set(key, promise);
        }
        return this.#pending.get(key);
    }

    async #save(api, id, key) {
        const existing = await this.#path(key);
        if (existing)
            return existing;

        const info = await api.fileInfo(id);
        const path = join(this.#directory, downloadName(info.name, key));
        const bytes = await api.downloadFile(id);
        await mkdir(this.#directory, { recursive: true, mode: 0o700 });
        const temp = join(this.#directory, `.download-${randomUUID()}.part`);
        try {
            await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
            // Publish the complete file without overwriting an existing path.
            await link(temp, path);
            return path;
        } catch (error) {
            if (error.code === 'EEXIST') {
                const existing = await this.#path(key);
                if (existing)
                    return existing;
            }
            throw error;
        } finally {
            await unlink(temp).catch(() => {});
        }
    }
}
