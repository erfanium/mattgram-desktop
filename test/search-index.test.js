import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';

function searchWorker(t) {
    const worker = new Worker(new URL('../electron/search-index.js', import.meta.url), {
        workerData: { filename: ':memory:' },
    });
    t.after(() => worker.terminate());
    let sequence = 0;
    function call(operation, ...args) {
        return new Promise((resolve, reject) => {
            const id = ++sequence;
            const fail = error => {
                worker.off('message', receive);
                reject(error);
            };
            const receive = response => {
                if (response.id !== id)
                    return;
                worker.off('message', receive);
                worker.off('error', fail);
                if (response.error)
                    reject(new Error(response.error));
                else
                    resolve(response.data);
            };
            worker.on('message', receive);
            worker.once('error', fail);
            worker.postMessage({ id, operation, args });
        });
    }
    return call;
}

const channel = (id, title) => ({ id, title, kind: 'channel', teamId: 'team', names: '', detail: '', activity: 0 });

test('direct message names and aliases match when typed in the other keyboard layout', async t => {
    const call = searchWorker(t);
    const dm = { ...channel('dm', 'Milad'), isDirect: true };
    const refresh = () => call('directory', [dm, channel('public', 'Milad')], [], ['team'], []);
    const matches = async query => (await call('search', query)).map(({ id, title }) => [id, title]);
    await refresh();
    assert.deepEqual(await matches('ءهمشی'), [['dm', 'Milad']]);

    await call('dmAliases', [['dm', ['Jesus', 'میلاد', 'Sam']]]);
    for (const query of ['ةثسعس', 'تثسعس', 'ldghn', 'سشپ', 'Jesus', 'میلاد'])
        assert.deepEqual(await matches(query), [['dm', 'Milad']], query);
    assert.deepEqual(await matches('سشئ'), []);
    await refresh();
    assert.deepEqual(await matches('ةثسعس'), [['dm', 'Milad']]);
    await call('dmAliases', []);
    assert.deepEqual(await matches('ةثسعس'), []);
    assert.deepEqual(await matches('ldghn'), []);
    assert.deepEqual(await matches('ءهمشی'), [['dm', 'Milad']]);
});

test('exclusions purge and block message indexing while keeping chats searchable', async t => {
    const call = searchWorker(t);
    const channels = [channel('uptime', 'Uptime'), channel('alerts', 'Build Alerts'),
        channel('engineering', 'Engineering')];
    await call('directory', channels, [], ['team'], []);
    const posts = ['uptime', 'alerts', 'engineering'].map(channelId => ({
        id: `post-${channelId}`, channelId, rootId: '', authorId: '', message: 'Deployment alert',
        attachments: [], created: 1, modified: 1,
    }));
    const ids = async query => (await call('search', query)).map(result => result.id).sort();
    await call('posts', posts);
    assert.deepEqual(await ids('Deployment alert'), ['post-alerts', 'post-engineering', 'post-uptime']);

    await call('messageIndexExclusions', [['uptime', true], ['alerts', true]]);
    assert.deepEqual(await ids(''), ['alerts', 'engineering', 'uptime']);
    assert.deepEqual(await ids('Build Alerts'), ['alerts']);
    assert.deepEqual(await ids('Deployment alert'), ['post-engineering']);
    assert.equal(await call('context', 'post-uptime'), null);
    await call('directory', channels, [], ['team'], []);
    await call('history', 'uptime', [posts[0]], { since: 123 });
    await call('posts', posts);
    assert.deepEqual(await ids('Deployment alert'), ['post-engineering']);
    assert.equal(await call('context', 'post-alerts'), null);

    await call('messageIndexExclusions', [['alerts', false], ['uptime', true], ['engineering', true]]);
    assert.deepEqual(await ids('Deployment alert'), []);
    await call('posts', posts);
    assert.deepEqual(await ids('Deployment alert'), ['post-alerts']);
});

test('message search returns the newest matches across the index by creation date', async t => {
    const call = searchWorker(t);
    await call('directory', [channel('engineering', 'Engineering')], [], ['team'], []);
    const posts = Array.from({ length: 1002 }, (_, index) => ({
        id: `post-${index}`, channelId: 'engineering', rootId: '', authorId: '',
        message: index === 0 ? 'Deployment deployment deployment' : 'Deployment alert',
        attachments: [], created: index + 1, modified: 2000 - index,
    }));
    await call('posts', posts);
    const results = await call('search', 'Deployment');
    assert.deepEqual(results.map(result => result.id), posts.slice(-40).reverse().map(post => post.id));
});
