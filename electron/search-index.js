import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';

import { searchablePostText } from './post-attachments.js';

function normalize(value) {
    return value.normalize('NFKD').toLowerCase()
        .replace(/\p{M}|[\u0640\u200d\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
        .replace(/[يىے]/gu, 'ی').replace(/ك/gu, 'ک').replace(/[ەةہ]/gu, 'ه')
        .replace(/[۰-۹٠-٩]/gu, digit => String(digit.charCodeAt(0) & 15))
        .replace(/\u200c/gu, ' ');
}

const tokens = value => value.match(/[\p{L}\p{N}]+/gu) ?? [];
const persian = /^\p{Script=Arabic}+$/u;

// Physical US QWERTY keys and their standard Persian (ISIRI 9147) outputs.
const keyboardRows = [
    ['qwertyuiop[]', 'QWERTYUIOP{}', 'ضصثقفغعهخحجچ', 'ًٌٍَُِّْ][}{'],
    ["asdfghjkl;'", 'ASDFGHJKL:"', 'شسیبلاتنمکگ', 'ؤئيإأآة»«:؛'],
    ['zxcvbnm,', 'ZXCVBNM<', 'ظطزرذدپو', 'كٓژٰ\u200cٔء>'],
];
const toPersian = new Map();
const toEnglish = new Map();
for (const [keys, shiftedKeys, plain, shifted] of keyboardRows) {
    for (const [index, key] of [...keys].entries()) {
        toPersian.set(key, plain[index]);
        toPersian.set(shiftedKeys[index], shifted[index]);
    }
}
for (const [key, output] of toPersian)
    if (persian.test(output))
        toEnglish.set(output, key);

function keyboardAliases(value) {
    const variants = new Set();
    for (const word of tokens(value.normalize('NFC').replace(/\p{M}/gu, ''))) {
        if (/^(?=[0-9]*[a-z])[a-z0-9]+$/iu.test(word)) {
            for (const spelling of [word, word.toLowerCase()])
                variants.add(normalize([...spelling].map(letter => toPersian.get(letter) ?? letter).join('')));
        } else if (persian.test(word)) {
            variants.add(normalize([...word].map(letter => toEnglish.get(letter) ??
                toEnglish.get(normalize(letter)) ?? letter).join('')));
        }
    }
    return [...variants].join('\n');
}

function aliases(value) {
    const joined = [];
    for (const run of value.matchAll(/\p{Script=Arabic}+(?:[ \t]+\p{Script=Arabic}+)+/gu)) {
        const words = run[0].split(/[ \t]+/u);
        for (let i = 1; i < words.length; i++)
            joined.push(words[i - 1] + words[i]);
    }
    return joined.join(' ');
}

function queryTerms(query) {
    const words = tokens(normalize(query)).slice(0, 12);
    const prefix = terms => terms.map(term => `"${term}"*`).join(' AND ');
    const variants = [prefix(words)];
    for (let i = 1; i < words.length; i++) {
        if (persian.test(words[i - 1]) && persian.test(words[i]))
            variants.push(prefix([...words.slice(0, i - 1), words[i - 1] + words[i], ...words.slice(i + 1)]));
    }
    return { words, match: variants.join(' OR ') };
}

function preview(message, words) {
    const line = message.replace(/\s+/gu, ' ').trim();
    if (line.length <= 200)
        return line;
    let offset = 0;
    for (const token of line.matchAll(/[\p{L}\p{M}\p{N}\u200c]+/gu)) {
        if (words.some(word => normalize(token[0]).replaceAll(' ', '').startsWith(word))) {
            offset = Math.max(0, token.index - 42);
            break;
        }
    }
    return `${offset ? '…' : ''}${line.slice(offset, offset + 200)}${line.length > offset + 200 ? '…' : ''}`;
}

const db = new DatabaseSync(workerData.filename);
db.exec(`
    PRAGMA secure_delete = ON;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS docs (
        key TEXT PRIMARY KEY, id TEXT NOT NULL, scope TEXT NOT NULL, channel_id TEXT NOT NULL,
        team_id TEXT NOT NULL, root_id TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL,
        names TEXT NOT NULL, body TEXT NOT NULL, aliases TEXT NOT NULL,
        created INTEGER NOT NULL, modified INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS docs_channel ON docs(channel_id, scope);
    CREATE INDEX IF NOT EXISTS docs_root ON docs(root_id);
    CREATE INDEX IF NOT EXISTS docs_timeline ON docs(channel_id, root_id, created, id) WHERE scope = 'message';
    CREATE TABLE IF NOT EXISTS deleted_posts (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS dm_search_aliases (id TEXT PRIMARY KEY, labels TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS search_profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT, image_version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history (
        id TEXT PRIMARY KEY, cursor TEXT, started INTEGER NOT NULL DEFAULT 0,
        since INTEGER NOT NULL DEFAULT 0, checked INTEGER NOT NULL DEFAULT 0, completed INTEGER NOT NULL DEFAULT 0
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(
        scope, names, body, aliases, content='docs', content_rowid='rowid',
        tokenize='unicode61 remove_diacritics 2', prefix='2 3'
    );
    CREATE TRIGGER IF NOT EXISTS docs_insert AFTER INSERT ON docs BEGIN
        INSERT INTO fts(rowid, scope, names, body, aliases)
            VALUES(new.rowid, new.scope, new.names, new.body, new.aliases);
    END;
    CREATE TRIGGER IF NOT EXISTS docs_delete AFTER DELETE ON docs BEGIN
        INSERT INTO fts(fts, rowid, scope, names, body, aliases)
            VALUES('delete', old.rowid, old.scope, old.names, old.body, old.aliases);
    END;
    CREATE TRIGGER IF NOT EXISTS docs_update AFTER UPDATE OF names, body, aliases ON docs
        WHEN old.names != new.names OR old.body != new.body OR old.aliases != new.aliases BEGIN
        INSERT INTO fts(fts, rowid, scope, names, body, aliases)
            VALUES('delete', old.rowid, old.scope, old.names, old.body, old.aliases);
        INSERT INTO fts(rowid, scope, names, body, aliases)
            VALUES(new.rowid, new.scope, new.names, new.body, new.aliases);
    END;
`);

if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    transaction(() => db.exec(`
        UPDATE history SET cursor=NULL, started=0, since=0, checked=0, completed=0
        WHERE id IN (SELECT channel_id FROM docs WHERE scope='message' AND title='');
        PRAGMA user_version = 1;
    `));
}

if (db.prepare('PRAGMA user_version').get().user_version < 2) {
    transaction(() => db.exec(`
        ALTER TABLE docs ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
        DELETE FROM history WHERE id IN (SELECT channel_id FROM docs WHERE scope='message' AND trim(detail)='');
        PRAGMA user_version = 2;
    `));
}

if (db.prepare('PRAGMA user_version').get().user_version < 3) {
    transaction(() => db.exec(`
        ALTER TABLE docs ADD COLUMN documents TEXT NOT NULL DEFAULT '[]';
        CREATE INDEX docs_files ON docs(created DESC, id DESC) WHERE scope = 'message' AND documents != '[]';
        DELETE FROM history;
        PRAGMA user_version = 3;
    `));
}

const save = db.prepare(`
    INSERT INTO docs(key, id, scope, channel_id, team_id, root_id, title, detail,
        names, body, aliases, created, modified, seen, attachments, documents)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET title=excluded.title, detail=excluded.detail, team_id=excluded.team_id,
        names=excluded.names, body=excluded.body, aliases=excluded.aliases, modified=excluded.modified,
        seen=max(docs.seen, excluded.seen), created=excluded.created, attachments=excluded.attachments,
        documents=excluded.documents
    WHERE docs.modified <= excluded.modified
`);
const rememberSeen = db.prepare('UPDATE docs SET seen = max(seen, ?) WHERE key = ?');
const markDeleted = db.prepare('INSERT OR IGNORE INTO deleted_posts VALUES (?)');
const removePost = db.prepare("DELETE FROM docs WHERE key = 'message:' || ? OR root_id = ?");
const isDeleted = db.prepare('SELECT 1 FROM deleted_posts WHERE id IN (?, ?)');
const hasChannel = db.prepare("SELECT 1 FROM docs WHERE key = 'channel:' || ?");
const baseChannelText = db.prepare("SELECT names, body FROM docs WHERE key = 'channel:' || ?");
const lookupLabels = db.prepare('SELECT labels FROM dm_search_aliases WHERE id = ?');
const writeLabels = db.prepare('INSERT OR REPLACE INTO dm_search_aliases VALUES (?, ?)');
const removeLabels = db.prepare('DELETE FROM dm_search_aliases WHERE id = ?');
const updateChannelAliases = db.prepare("UPDATE docs SET aliases = ? WHERE key = 'channel:' || ?");
const saveHistory = db.prepare('INSERT OR REPLACE INTO history VALUES (?, ?, ?, ?, ?, ?)');
const conversationMatches = db.prepare(`
    WITH hits AS MATERIALIZED (
        SELECT rowid, bm25(fts, 0.0, 4.0, 1.0, 0.35) AS score
        FROM fts WHERE fts MATCH ? ORDER BY rowid LIMIT 1000
    )
    SELECT d.id, d.scope AS kind, d.channel_id AS channelId, d.team_id AS teamId, d.root_id AS rootId,
        CASE WHEN d.scope = 'message' THEN '' ELSE d.title END AS title,
        d.detail, d.attachments, d.created, c.title AS conversation, c.team_id AS conversationTeam
    FROM hits JOIN docs d ON d.rowid = hits.rowid
    LEFT JOIN docs c ON d.scope = 'message' AND c.key = 'channel:' || d.channel_id
    ORDER BY hits.score, d.created DESC LIMIT ?
`);
const messageMatches = db.prepare(`
    SELECT d.id, d.scope AS kind, d.channel_id AS channelId, d.root_id AS rootId,
        '' AS title, d.detail, d.attachments, d.created, c.title AS conversation, c.team_id AS conversationTeam
    FROM fts JOIN docs d ON d.rowid = fts.rowid
    LEFT JOIN docs c ON c.key = 'channel:' || d.channel_id
    WHERE fts MATCH ?
    ORDER BY d.created DESC, d.id DESC LIMIT ?
`);
const recentChannels = db.prepare(`
    SELECT id, scope AS kind, channel_id AS channelId, team_id AS teamId, title, detail FROM docs
    WHERE scope = 'channel' ORDER BY created DESC LIMIT 8
`);
const filePosts = db.prepare(`
    SELECT d.id, d.channel_id AS channelId, d.root_id AS rootId, d.detail AS message, d.created,
        c.title AS conversation, d.title AS authorId, d.documents
    FROM docs d JOIN docs c ON c.key = 'channel:' || d.channel_id
    WHERE d.scope = 'message' AND d.documents != '[]'
    ORDER BY d.created DESC, d.id DESC LIMIT ?
`);
const removeExcludedMessages = db.prepare("DELETE FROM docs WHERE scope = 'message' AND channel_id IN (SELECT value FROM json_each(?))");
const removeExcludedHistory = db.prepare('DELETE FROM history WHERE id IN (SELECT value FROM json_each(?))');
const messageColumns = 'id, detail AS message, title AS authorId, created, attachments';
const profileById = db.prepare('SELECT id, name, username, image_version AS imageVersion FROM search_profiles WHERE id = ?');
const saveProfile = db.prepare('INSERT OR REPLACE INTO search_profiles VALUES (?, ?, ?, ?)');
const messageById = db.prepare(`
    SELECT ${messageColumns}, channel_id AS channelId, root_id AS rootId
    FROM docs WHERE key = 'message:' || ?
`);
const nearby = Object.fromEntries(['before', 'after'].map(direction => {
    const before = direction === 'before';
    const order = before ? 'DESC' : 'ASC';
    return [direction, db.prepare(`
        SELECT ${messageColumns}
        FROM docs WHERE scope = 'message' AND channel_id = ? AND root_id = ?
            AND (created, id) ${before ? '<' : '>'} (?, ?)
        ORDER BY created ${order}, id ${order} LIMIT 8
    `)];
}));

function transaction(fn) {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function channelAliases(names, body, labels = '') {
    const normalizedLabels = normalize(labels);
    return `${normalizedLabels}\n${aliases(`${names}\n${body}\n${normalizedLabels}`)}\n${keyboardAliases(labels)}`;
}

function deletePost(id) {
    markDeleted.run(id);
    removePost.run(id, id);
}

let excludedChannels = new Set();

function storePosts(posts, seen = 0) {
    for (const post of posts) {
        if (excludedChannels.has(post.channelId) || !hasChannel.get(post.channelId))
            continue;
        if (post.deleted) {
            deletePost(post.id);
            continue;
        }
        if (isDeleted.get(post.id, post.rootId))
            continue;
        const body = normalize(searchablePostText(post.message, post.attachments));
        const key = `message:${post.id}`;
        const result = save.run(key, post.id, 'message', post.channelId, '', post.rootId, post.authorId || '', post.message,
            '', body, aliases(body), post.created, post.modified, seen, JSON.stringify(post.attachments),
            JSON.stringify(post.documents ?? []));
        if (!result.changes && seen)
            rememberSeen.run(seen, key);
    }
}

const operations = {
    messageIndexExclusions(entries) {
        const excluded = [...new Map(entries)].filter(([, hidden]) => hidden).map(([id]) => id);
        const ids = JSON.stringify(excluded);
        transaction(() => {
            removeExcludedMessages.run(ids);
            removeExcludedHistory.run(ids);
        });
        excludedChannels = new Set(excluded);
        return excluded;
    },
    reindex() {
        transaction(() => db.exec(`
            INSERT INTO fts(fts) VALUES ('rebuild');
            DELETE FROM history;
        `));
    },
    directory(channels, categories, teams, categoryTeams) {
        return transaction(() => {
            const ids = JSON.stringify(channels.map(channel => channel.id));
            db.prepare("DELETE FROM docs WHERE scope IN ('channel', 'message') AND channel_id NOT IN (SELECT value FROM json_each(?))").run(ids);
            db.prepare('DELETE FROM history WHERE id NOT IN (SELECT value FROM json_each(?))').run(ids);
            db.prepare("DELETE FROM docs WHERE scope='category' AND (team_id IN (SELECT value FROM json_each(?)) OR team_id NOT IN (SELECT value FROM json_each(?)))")
                .run(JSON.stringify(categoryTeams), JSON.stringify(teams));
            for (const item of [...channels, ...categories]) {
                const nameText = `${item.title} ${item.names}`;
                const names = item.isDirect ? `${normalize(nameText)}\n${keyboardAliases(nameText)}` : normalize(nameText);
                const body = normalize(item.detail);
                const terms = item.kind === 'channel'
                    ? channelAliases(names, body, lookupLabels.get(item.id)?.labels) : aliases(`${names}\n${body}`);
                save.run(`${item.kind}:${item.id}`, item.id, item.kind, item.kind === 'channel' ? item.id : '',
                    item.teamId, '', item.title, item.detail, names, body, terms,
                    item.activity, Date.now(), 0, '[]', '[]');
            }
            return db.prepare('SELECT * FROM history').all();
        });
    },
    history(id, posts, state, seen = 0, reconcile = false) {
        if (excludedChannels.has(id))
            return;
        transaction(() => {
            storePosts(posts, seen);
            if (reconcile)
                db.prepare("DELETE FROM docs WHERE scope='message' AND channel_id=? AND seen < ? AND modified < ?")
                    .run(id, seen, seen);
            saveHistory.run(id, state.cursor, state.started, state.since, state.checked, state.completed);
        });
    },
    posts: posts => transaction(() => storePosts(posts)),
    profiles: profiles => transaction(() => {
        for (const { id, name, username, imageVersion } of profiles)
            saveProfile.run(id, name, username ?? null, imageVersion);
    }),
    delete: id => transaction(() => deletePost(id)),
    files: limit => filePosts.all(limit).map(post => ({
        ...post, documents: JSON.parse(post.documents), profile: profileById.get(post.authorId),
    })),
    dmAliases(entries) {
        transaction(() => {
            const previous = new Map(db.prepare('SELECT id, labels FROM dm_search_aliases').all()
                .map(({ id, labels }) => [id, labels]));
            const next = new Map(entries.map(([id, labels]) => [id, labels.join('\n')]));
            for (const id of new Set([...previous.keys(), ...next.keys()])) {
                const labels = next.get(id);
                if (labels === previous.get(id))
                    continue;
                if (labels)
                    writeLabels.run(id, labels);
                else
                    removeLabels.run(id);
                const doc = baseChannelText.get(id);
                if (doc)
                    updateChannelAliases.run(channelAliases(doc.names, doc.body, labels), id);
            }
        });
    },
    context(id) {
        const post = messageById.get(id);
        if (!post)
            return null;
        const args = [post.channelId, post.rootId, post.created, post.id];
        const root = post.rootId ? messageById.get(post.rootId) : null;
        return [
            ...(root?.channelId === post.channelId ? [root] : []),
            ...nearby.before.all(...args).reverse(),
            post,
            ...nearby.after.all(...args),
        ].map(message => ({ ...message, attachments: JSON.parse(message.attachments),
            profile: profileById.get(message.authorId) }));
    },
    search(query) {
        if (!query.trim())
            return recentChannels.all();
        const { words, match } = queryTerms(query);
        if (!words.length)
            return [];
        const fields = `{names body aliases}:(${match})`;
        return [
            ...conversationMatches.all(`scope:(channel OR category) AND ${fields}`, 12),
            ...messageMatches.all(`scope:message AND ${fields}`, 40),
        ].map(({ attachments, ...result }) => result.kind === 'message'
            ? { ...result, teamId: result.conversationTeam,
                detail: preview(searchablePostText(result.detail, JSON.parse(attachments)), words) } : result);
    },
};

parentPort.on('message', ({ id, operation, args }) => {
    try {
        parentPort.postMessage({ id, data: operations[operation](...args) });
    } catch (error) {
        parentPort.postMessage({ id, error: error.message });
    }
});
