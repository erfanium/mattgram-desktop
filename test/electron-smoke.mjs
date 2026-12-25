import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const testDir = process.argv[2];
const cert = await readFile(join(testDir, 'cert.pem'));
const key = await readFile(join(testDir, 'key.pem'));
const pin = createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const profile = join(testDir, 'profile');
const downloadDirectory = join(testDir, 'Downloads', 'mattgram');
const me = { id: 'me', username: 'mock', first_name: 'Ava' };
const other = { id: 'other', username: 'colleague', first_name: 'Riley' };
const reactor = { id: 'reactor', username: 'sara', first_name: 'Sara' };
const previewAuthor = { id: 'preview-author', username: 'shahin', first_name: 'Shahin' };
const dm = { id: 'dm', type: 'D', name: 'me__other' };
const channel = { id: 'dev', team_id: 'team', type: 'O', display_name: 'Engineering', purpose: 'Planning, releases, and team updates' };
const general = { id: 'gen', team_id: 'team', type: 'O', display_name: 'General' };
const ops = { id: 'ops', team_id: 'team', type: 'P', display_name: 'Operations' };
const uptime = { id: 'uptime', team_id: 'team', type: 'O', name: 'uptime', display_name: 'Uptime', last_post_at: Date.now() };
const group = { id: 'group', type: 'G', display_name: 'گروه هماهنگی' };
const now = Date.now();
const root = { id: 'root', channel_id: channel.id, user_id: other.id, create_at: now - 90000, message: ':thumbsup_light_skin_tone: @ava **سلام دنیا**، این یک پیام آزمایشی است. **#نسخه** `#code :+1_light_skin_tone:` [Release notes](https://example.com/)', reply_count: 1 };
const subsequent = { id: 'second', channel_id: channel.id, user_id: other.id, create_at: now - 60000, message: 'Build looks good! Which release are we targeting?' };
const own = { id: 'third', channel_id: channel.id, user_id: me.id, create_at: now - 45000, message: 'Let’s go with the **November release**. The checklist is ready.' };
const firstReply = { id: 'reply', root_id: root.id, user_id: me.id, create_at: now - 50000, message: 'I’ll review the notes before lunch.' };
const oldRoot = { id: 'old-root', channel_id: channel.id, user_id: other.id, create_at: now - 900000, message: 'کِتاب‌خانه کد ۱۲۳', reply_count: 1 };
const oldReply = { id: 'old-reply', channel_id: channel.id, root_id: root.id, user_id: reactor.id, create_at: now - 80000, message: 'پیام نخستِ گفت‌وگو' };
const contextBefore = { ...oldRoot, id: 'context-before', create_at: now - 910000, message: 'Before the search preview' };
const contextAfter = { ...oldRoot, id: 'context-after', create_at: now - 850000, message: 'After the search preview' };
const previewLong = { ...oldRoot, id: 'preview-long', user_id: previewAuthor.id, create_at: now - 800000,
    message: `نشانه پیش‌نمایش\n\n${'A longer paragraph to make the chat context scrollable.\n\n'.repeat(40)}**پایان کامل پیام** :+1_light_skin_tone:` };
const previewShort = { ...oldRoot, id: 'preview-short', user_id: me.id, create_at: now - 500000, message: 'نشانه پیش‌نمایش کوتاه' };
const report = { id: 'file-pdf', name: 'Report.pdf', extension: 'pdf', size: 2048 };
const sheet = { id: 'file-xlsx', name: 'Budget.xlsx', extension: 'xlsx', size: 4096 };
const sheetBytes = Buffer.from('Mock spreadsheet bytes');
const video = { id: 'file-video', name: 'Walkthrough.MP4', mime_type: 'video/mp4', size: 8192 };
const image = { id: 'file-image', name: 'Diagram.png', mime_type: 'image/png', has_preview_image: false };
Object.assign(oldRoot, { file_ids: [report.id, video.id, image.id], metadata: { files: [report, video, image] } });
Object.assign(oldReply, { file_ids: [sheet.id], metadata: { files: [sheet] } });
Object.assign(contextBefore, { file_ids: [image.id], metadata: { files: [image] } });
const monitorAlert = { id: 'monitor-alert', channel_id: uptime.id, user_id: other.id, create_at: now, message: '',
    props: { attachments: [{ title: 'Healthcheck service went down.', title_link: 'https://example.com/health',
        color: '#FF0000', fields: [{ title: 'Error', value: 'Connection refused' },
            { title: 'Time (UTC)', value: '12:34', short: true }] }] } };
let historyRequests = 0;
let uptimeHistoryRequests = 0;
let contextNetworkReads = 0;
let sheetDownloadRequests = 0;
let extraTeam = false;
let remoteMessage = false;
let liveMessage = false;
let dmRead = 1;
let dmActivityChecks = 0;
let historyOffline = false;
let oldRootRemoved = false;
let delayedChannelLookup;
let reply, posted, revoked = false, signIns = 0;
let bookmarkedPost, following = false, unread = 1, ownDeleted = false, deleteAttempts = 0;
let liveReply, threadReadThrough = 0, unreadMentions = 0;
const threadReplies = () => [liveReply, reply, firstReply].filter(Boolean);
const reactions = [{ post_id: root.id, user_id: reactor.id, emoji_name: '+1' },
    { post_id: root.id, user_id: reactor.id, emoji_name: '+1_light_skin_tone' },
    { post_id: subsequent.id, user_id: me.id, emoji_name: 'tada' }];
const withReactions = post => ({ ...post, metadata: { ...post.metadata, reactions: reactions.filter(r => r.post_id === post.id) } });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=', 'base64');
const pickedPhoto = join(testDir, 'picked.png');
await writeFile(pickedPhoto, png);
let uploadedPhotos = [];
let photoUploadAttempts = 0;
let originalPhotoRequests = 0;
const errors = [];
const dmBase = { ...subsequent, id: 'dm-post', channel_id: dm.id, create_at: now - 2 * 86_400_000, message: 'A private message.' };
const dmIncoming = { ...dmBase, id: 'remote-post', message: 'Message sent from another device.' };
const dmLive = { ...dmBase, id: 'live-post', message: 'Message received while the chat is open.' };
const dmPosts = () => [...(liveMessage ? [dmLive] : []), ...(remoteMessage ? [dmIncoming] : []), dmBase];
const dmMetadata = () => ({ ...dm, last_post_at: dmPosts()[0].create_at, last_root_post_at: dmPosts()[0].create_at,
    total_msg_count: dmPosts().length, total_msg_count_root: dmPosts().length });

function list(posts) {
    return { order: posts.map(post => post.id), posts: Object.fromEntries(posts.map(post => [post.id, post])) };
}

const server = https.createServer({ cert, key }, async (req, res) => {
    const { pathname: path, searchParams } = new URL(req.url, 'https://localhost');
    if (path.startsWith('/api/v4/posts/') && req.method === 'GET')
        contextNetworkReads++;
    const body = [];
    for await (const chunk of req)
        body.push(chunk);
    const payload = Buffer.concat(body);
    const data = body.length && path !== '/api/v4/files' ? JSON.parse(payload) : null;
    const respond = (value, status = 200, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(value));
    };
    try {
        if (path === '/api/v4/users/login') {
            assert.deepEqual(data, { login_id: 'mock', password: 'test-password' });
            signIns++;
            return respond(me, 200, { Token: 'fake-mattermost-token' });
        }
        assert.equal(req.headers.authorization, 'Bearer fake-mattermost-token');
        if (path.startsWith('/api/v4/users/me/teams/team/threads/root/read/')) {
            assert.equal(req.method, 'PUT');
            const through = Number(path.split('/').at(-1));
            assert(threadReplies().some(post => post.create_at + 1 === through));
            threadReadThrough = Math.max(threadReadThrough, through);
            if (threadReadThrough >= threadReplies()[0].create_at)
                unread = 0;
            unreadMentions = Number(Boolean(liveReply && liveReply.create_at >= threadReadThrough));
            return respond({ unread_replies: unread, unread_mentions: unreadMentions });
        }
        switch (path) {
        case '/api/v4/files/file-xlsx/info':
            return respond(sheet);
        case '/api/v4/files/file-xlsx':
            assert.equal(searchParams.get('download'), '1');
            if (++sheetDownloadRequests === 1)
                return respond({ message: 'Download unavailable.' }, 503);
            res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
            return res.end(sheetBytes);
        case '/api/v4/files': {
            assert.equal(req.method, 'POST');
            const form = await new Response(payload, { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
            assert.equal(form.get('channel_id'), channel.id);
            const files = form.getAll('files');
            assert.deepEqual(files.map(file => file.name), ['picked.png', 'pasted.png']);
            for (const file of files) {
                assert.equal(file.type, 'image/png');
                assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
            }
            if (++photoUploadAttempts === 1)
                return respond({ message: 'Photo upload unavailable.' }, 503);
            uploadedPhotos = files.map((file, index) => ({
                id: `photo-${index}`, name: file.name, has_preview_image: true, width: 1200, height: 900,
            }));
            return respond({ file_infos: uploadedPhotos }, 201);
        }
        case '/api/v4/files/photo-0':
            originalPhotoRequests++;
            res.writeHead(200, { 'Content-Type': 'image/png' });
            return res.end(png);
        case '/api/v4/files/photo-1/preview':
            return respond({ message: 'No preview available.' }, 404);
        case '/api/v4/files/photo-0/preview':
        case '/api/v4/files/photo-1/thumbnail':
        case '/api/v4/users/me/image':
        case '/api/v4/users/other/image':
        case '/api/v4/users/reactor/image':
        case '/api/v4/users/preview-author/image':
        case '/api/v4/emoji/custom-id/image':
            res.writeHead(200, { 'Content-Type': 'image/png' });
            return res.end(png);
        case '/api/v4/emoji':
            return respond([{ name: 'team-mascot' }]);
        case '/api/v4/emoji/name/team-mascot':
            return respond({ id: 'custom-id' });
        case '/api/v4/teams/team/posts/search':
            assert.equal(data.terms, '#نسخه');
            return respond(list([root]));
        case '/api/v4/reactions':
            assert.equal(req.method, 'POST');
            assert.equal(data.user_id, me.id);
            reactions.push(data);
            return respond(data, 201);
        case '/api/v4/users/me/posts/root/reactions/%2B1':
            assert.equal(req.method, 'DELETE');
            reactions.splice(reactions.findIndex(r => r.user_id === me.id && r.emoji_name === '+1'), 1);
            return respond({ status: 'OK' });
        case '/api/v4/users/me': return respond(me);
        case '/api/v4/users/autocomplete': {
            assert.equal(searchParams.get('in_team'), 'team');
            assert.equal(searchParams.get('in_channel'), 'dev');
            const term = searchParams.get('name');
            const matching = profiles => profiles.filter(profile => !term || profile.username.startsWith(term));
            return respond({ users: matching([other]), out_of_channel: matching([reactor]) });
        }
        case '/api/v4/users':
            assert.equal(searchParams.get('in_channel'), 'dm');
            return respond([other]);
        case '/api/v4/users/search':
            assert.equal(data.in_channel_id, 'dm');
            return respond(data.term === 'col' ? [other] : []);
        case '/api/v4/users/me/teams': return respond([{ id: 'team', display_name: 'Demo Workspace' },
            ...(extraTeam ? [{ id: 'extra', display_name: 'Second team' }] : [])]);
        case '/api/v4/users/me/teams/extra/channels/categories':
            return respond({ categories: [] });
        case '/api/v4/users/me/teams/team/channels':
            return respond([channel, general, ops, uptime]);
        case '/api/v4/users/me/teams/team/channels/categories':
            return respond({ order: ['work', 'private'], categories: [
                { id: 'private', display_name: 'Internal', channel_ids: ['ops'], collapsed: true },
                { id: 'work', display_name: 'Projects', channel_ids: ['dev'] },
            ] });
        case '/api/v4/users/me/teams/team/channels/members':
            return respond([{ channel_id: dm.id, msg_count: dmRead, msg_count_root: dmRead },
                ...[channel, group, general, ops, uptime].map(item => ({ channel_id: item.id, msg_count: 0 }))]);
        case '/api/v4/channels/members/me/view':
            assert.equal(req.method, 'POST');
            assert.deepEqual(data, { channel_id: dm.id, collapsed_threads_supported: true });
            dmRead = dmPosts().length;
            return respond({ status: 'OK' });
        case '/api/v4/users/me/posts/flagged':
            return respond(list(bookmarkedPost ? [bookmarkedPost] : []));
        case '/api/v4/users/me/preferences':
        case '/api/v4/users/me/preferences/delete': {
            const post = [root, own].find(item => item.id === data[0]?.name);
            assert(post);
            assert.deepEqual(data, [{ user_id: 'me', category: 'flagged_post', name: post.id, value: 'true' }]);
            bookmarkedPost = req.method === 'PUT' ? post : null;
            return respond({ status: 'OK' });
        }
        case '/api/v4/users/me/teams/team/threads':
            return respond({ threads: following ? [{ post: root, reply_count: threadReplies().length,
                unread_replies: unread, unread_mentions: unreadMentions, last_reply_at: threadReplies()[0].create_at }] : [] });
        case '/api/v4/users/me/teams/team/threads/root/following':
            following = req.method === 'PUT';
            return respond({ status: 'OK' });
        case '/api/v4/users/me/channels': return respond([dmMetadata(), channel, group, general, ops, uptime]);
        case '/api/v4/users/ids': return respond([me, other, reactor, previewAuthor].filter(profile => data.includes(profile.id)));
        case '/api/v4/users/username/colleague': return respond(other);
        case '/api/v4/channels/direct':
            assert.deepEqual(data, [me.id, other.id]);
            return respond(dm, 201);
        case '/api/v4/channels/dev':
            if (delayedChannelLookup)
                await new Promise(resolve => { delayedChannelLookup.release = resolve; });
            return respond(channel);
        case '/api/v4/channels/dm': return respond(dm);
        case '/api/v4/channels/group': return respond(group);
        case '/api/v4/channels/uptime': return respond(uptime);
        case '/api/v4/posts/old-root': return respond(oldRoot);
        case '/api/v4/posts/old-reply': return respond(oldReply);
        case '/api/v4/channels/dev/posts':
            if (searchParams.has('since') || searchParams.get('per_page') === '100') {
                historyRequests++;
                if (historyOffline)
                    return respond({ message: 'Offline history.' }, 503);
                if (searchParams.get('before') === root.id)
                    return respond(list([previewShort, previewLong, contextAfter, ...(oldRootRemoved ? [] : [oldRoot]), contextBefore]));
                if (searchParams.has('before') || searchParams.has('since'))
                    return respond(list([]));
                return respond(list([...(ownDeleted ? [] : [own]), oldReply, root]));
            }
            if (searchParams.get('before') === oldRoot.id)
                return respond(list([contextBefore]));
            if (searchParams.get('after') === oldRoot.id)
                return respond(list([contextAfter, root]));
            if (searchParams.get('per_page') === '1') {
                assert.equal(searchParams.get('skipFetchThreads'), 'true');
                return respond(list([posted || reply || (ownDeleted ? subsequent : own)]));
            }
            return respond(list([posted, ownDeleted ? null : own, subsequent, { ...root, reply_count: reply ? 2 : 1 }].filter(Boolean).map(withReactions)));
        case '/api/v4/posts/third':
            assert.equal(req.method, 'DELETE');
            if (++deleteAttempts === 1)
                return respond({ message: 'Deleting is disabled.' }, 403);
            ownDeleted = true;
            return respond({ status: 'OK' });
        case '/api/v4/posts/third/patch':
            assert.equal(req.method, 'PUT');
            assert.deepEqual(data, { message: 'The **November release** checklist was updated.' });
            Object.assign(own, { message: data.message, edit_at: Date.now(), update_at: Date.now() });
            return respond(own);
        case '/api/v4/posts/new-reply':
            assert.equal(req.method, 'DELETE');
            reply = null;
            return respond({ status: 'OK' });
        case '/api/v4/posts/new-post':
            assert.equal(req.method, 'DELETE');
            posted = null;
            return respond({ status: 'OK' });
        case '/api/v4/posts/new-post/thread':
            return respond(list(posted ? [posted] : []));
        case '/api/v4/channels/dev/pinned':
            return respond(list([{ ...subsequent, is_pinned: true }]));
        case '/api/v4/channels/gen/pinned':
        case '/api/v4/channels/ops/pinned':
        case '/api/v4/channels/dm/pinned':
        case '/api/v4/channels/group/pinned':
        case '/api/v4/channels/uptime/pinned':
            return respond(list([]));
        case '/api/v4/channels/gen/posts':
        case '/api/v4/channels/ops/posts':
        case '/api/v4/channels/group/posts':
            return respond(list([]));
        case '/api/v4/channels/uptime/posts':
            if (searchParams.has('since') || searchParams.get('per_page') === '100')
                uptimeHistoryRequests++;
            return respond(list(searchParams.has('before') || searchParams.has('since') ? [] : [monitorAlert]));
        case '/api/v4/channels/dm/posts':
            if (searchParams.has('since')) {
                const since = Number(searchParams.get('since'));
                if (since === (liveMessage ? dmIncoming.create_at : dmBase.create_at) - 1)
                    dmActivityChecks++;
                return respond(list(dmPosts().filter(post => post.create_at > since)));
            }
            return respond(list(searchParams.has('before') ? [] : dmPosts()));
        case '/api/v4/posts/root/thread':
            return respond(list([root, ...threadReplies()].map(withReactions)));
        case '/api/v4/posts': {
            const value = { id: data.root_id ? 'new-reply' : 'new-post', user_id: me.id, create_at: now + 1, ...data };
            assert.equal(data.channel_id, channel.id);
            if (data.file_ids) {
                assert.deepEqual(data.file_ids, uploadedPhotos.map(photo => photo.id));
                value.metadata = { files: uploadedPhotos };
            }
            if (data.root_id) {
                assert.equal(data.root_id, root.id);
                reply = value;
            } else {
                posted = value;
            }
            return respond(value, 201);
        }
        case '/api/v4/users/logout':
            revoked = true;
            return respond({ status: 'OK' });
        default:
            throw new Error(`Unexpected path ${path}`);
        }
    } catch (error) {
        errors.push(error);
        return respond({ message: error.message }, 500);
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `https://127.0.0.1:${server.address().port}`;

async function until(fn, message) {
    for (let index = 0; index < 100; index++) {
        const value = await fn();
        if (value)
            return value;
        await pause(60);
    }
    throw new Error(message);
}

let child, socket;
async function launch() {
    let logs = '';
    const launcher = process.env.MATTGRAM_LAUNCHER;
    child = spawn(launcher || join(project, 'node_modules/.bin/electron'), [
        '--ozone-platform=x11', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--password-store=gnome-libsecret',
        `--ignore-certificate-errors-spki-list=${pin}`, ...(launcher ? [] : ['.']),
    ], { cwd: project, env: { ...process.env, HOME: testDir, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' } });
    for (const stream of [child.stdout, child.stderr])
        stream.on('data', data => { logs += data; });
    const port = await until(() => {
        if (child.exitCode !== null)
            throw new Error(logs);
        return logs.match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/)?.[1];
    }, 'Electron DevTools did not start');
    const page = await until(async () => {
        const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then(res => res.json());
        return pages.find(item => item.type === 'page' && item.url.startsWith('file:'));
    }, 'Renderer did not open');

    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, { once: true });
        socket.addEventListener('error', reject, { once: true });
    });
    let id = 0;
    function cdp(method, params = {}) {
        const call = ++id;
        return new Promise((resolve, reject) => {
            function receive(event) {
                const response = JSON.parse(event.data);
                if (response.id !== call)
                    return;
                socket.removeEventListener('message', receive);
                if (response.error)
                    reject(new Error(response.error.message));
                else
                    resolve(response.result);
            }
            socket.addEventListener('message', receive);
            socket.send(JSON.stringify({ id: call, method, params }));
        });
    }
    async function evaluate(expression) {
        const response = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (response.exceptionDetails)
            throw new Error(response.exceptionDetails.exception?.description || 'Renderer execution failed.');
        return response.result.value;
    }
    const button = async (label, scope = '') => {
        assert(await evaluate(`(() => {
            const btn = [...document.querySelectorAll(${JSON.stringify(`${scope} button`.trim())})]
                .find(el => (el.getAttribute('aria-label') || el.textContent.trim()) === ${JSON.stringify(label)});
            if (!btn) return false;
            btn.click();
            return true;
        })()`), `No button: ${label}`);
    };
    const waitText = text => until(() => evaluate(`document.body?.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())})`), `Missing text: ${text}`);
    const fill = async (selector, value) => {
        await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), `Missing field: ${selector}`);
        await evaluate(`(() => {
            const field = document.querySelector(${JSON.stringify(selector)});
            const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, ${JSON.stringify(value)});
            field.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
    };
    return { cdp, evaluate, button, waitText, fill };
}

async function stop() {
    socket?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
        const done = new Promise(resolve => child.once('exit', resolve));
        child.kill('SIGTERM');
        await done;
    }
}

try {
    let ui = await launch();
    await ui.waitText('Sign in to Mattermost');
    assert(await ui.evaluate("!document.querySelector('.window-bar, .window-controls')"));
    assert.equal(await ui.evaluate("document.querySelector('#server').value"), '');
    await ui.fill('#server', url);
    await ui.fill('#username', 'mock');
    await ui.fill('#password', 'test-password');
    await ui.button('Sign in');
    await ui.waitText('Engineering');
    const flatOrder = () => ui.evaluate(`[...document.querySelectorAll('.conversation-list[aria-label=Chats] .conversation-row')]
        .map(row => row.ariaLabel)`);
    await until(async () => {
        const order = await flatOrder();
        return order[0] === 'Uptime' && order.indexOf('Riley') > 0 && order.indexOf('Riley') < order.indexOf('Engineering') &&
            await ui.evaluate("!document.querySelector('.channel-category')");
    }, 'Channels and DMs were not mixed by last message by default');
    const cycleSort = () => ui.evaluate("document.querySelector('.channel-sort').click()");
    const firstInChannelGroup = () => ui.evaluate(`[...document.querySelectorAll('.channel-category')]
        .find(section => section.querySelector('h3 bdi').textContent === 'Channels')?.querySelector('.conversation-row')?.ariaLabel`);
    await cycleSort();
    await ui.waitText('Projects');
    await until(async () => await firstInChannelGroup() === 'Uptime',
        'Grouped sorting did not show the most recent channel first in its category');
    await until(() => ui.evaluate(`(() => {
        const section = document.querySelector('.channel-category:last-child');
        return section.querySelector('h3 bdi').textContent === 'Direct' &&
            [...section.querySelectorAll('.conversation-row')].map(row => row.ariaLabel).join(',') === 'Riley,${group.display_name}';
    })()`), 'Direct did not group DMs and group messages by last message');
    assert.equal(await ui.evaluate("document.querySelectorAll('.brand, .brand-icon, button[aria-label^=Refresh]').length"), 0);
    assert(await ui.evaluate(`(() => {
        const tabs = [...document.querySelectorAll('.sidebar-tabs button')];
        return tabs.map(tab => tab.ariaLabel).join(',') === 'Chats,Bookmarks,Threads,Files' && tabs.every(tab => tab.innerText.trim() === '' &&
            tab.getBoundingClientRect().top === tabs[0].getBoundingClientRect().top &&
            tab.querySelector('svg') && tab.getAttribute('aria-label')) && !document.querySelector('select[aria-label=Team]');
    })()`), 'Expected one row of icon-only tabs and no single-team picker');
    assert(await ui.evaluate(`document.querySelector('.conversation-list .channel-sort').textContent === '' &&
        !document.querySelector('.sidebar-top .channel-sort, .sidebar select')`));
    const tabBounds = () => ui.evaluate(`[...document.querySelectorAll('.sidebar-tabs button')].map(tab => {
        const { x, width } = tab.getBoundingClientRect();
        return [x, width];
    })`);
    const channelTabBounds = await tabBounds();
    const swipeY = await ui.evaluate("Math.round(document.querySelector('.sidebar-pages').getBoundingClientRect().top + 20)");
    const swipeSidebar = (deltaX, deltaY = 0) => ui.cdp('Input.dispatchMouseEvent', {
        type: 'mouseWheel', x: 130, y: swipeY, deltaX, deltaY,
    });
    const activeTab = () => ui.evaluate("document.querySelector('.sidebar-tabs [aria-pressed=true]').ariaLabel");
    await swipeSidebar(0, 100);
    assert.equal(await activeTab(), 'Chats', 'Vertical scrolling changed tabs');
    await ui.cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    const touch = (type, x) => ui.cdp('Input.dispatchTouchEvent', {
        type, touchPoints: x === undefined ? [] : [{ x, y: swipeY }],
    });
    const swipeOffset = () => ui.evaluate("document.querySelector('.sidebar-pages').scrollLeft");
    await touch('touchStart', 275);
    await touch('touchMove', 190);
    await touch('touchMove', 55);
    const heldOffset = await until(async () => {
        const offset = await swipeOffset();
        return offset > 150 && offset < 290 && offset;
    }, 'The channel list did not follow the swipe');
    await pause(550);
    assert.equal(await swipeOffset(), heldOffset, 'The sidebar snapped while contact was still held');
    assert.equal(await activeTab(), 'Chats', 'The tab changed while contact was still held');
    await touch('touchEnd');
    await until(async () => await activeTab() === 'Bookmarks', 'The sidebar did not snap to Bookmarks when contact ended');
    await ui.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
    assert.deepEqual(await tabBounds(), channelTabBounds, 'Sidebar tabs shifted when the sort button disappeared');
    await swipeSidebar(-300);
    await until(async () => await activeTab() === 'Chats' && await swipeOffset() === 0,
        'Sort button did not return on the Chats tab');
    const sortBounds = () => ui.evaluate(`(() => {
        const { x, y } = document.querySelector('.channel-sort').getBoundingClientRect();
        return [x, y];
    })()`);
    const groupedSortBounds = await sortBounds();
    await cycleSort();
    await until(() => ui.evaluate(`!document.querySelector('.channel-category') &&
        document.querySelector('.conversation-list .conversation-row')?.ariaLabel === 'Uptime'`), 'Flat sorting did not show the most recent channel first');
    assert.deepEqual(await sortBounds(), groupedSortBounds, 'Sort button shifted between grouped and flat modes');
    await cycleSort();
    await until(async () => await firstInChannelGroup() === 'Uptime',
        'Sort button did not cycle back to categories sorted by last message');
    await swipeSidebar(600);
    await until(async () => await activeTab() === 'Threads', 'A continuous swipe did not skip from Chats to Threads');
    await swipeSidebar(-600);
    await until(async () => await activeTab() === 'Chats', 'A reverse swipe did not skip from Threads back to Chats');
    await ui.button('Close sidebar');
    await until(() => ui.evaluate(`!document.querySelector('.sidebar').getClientRects().length &&
        document.activeElement?.ariaLabel === 'Open sidebar'`), 'Sidebar did not collapse or lost keyboard focus');
    await ui.button('Open sidebar');
    await until(() => ui.evaluate(`document.querySelector('.sidebar').getClientRects().length &&
        document.activeElement?.ariaLabel === 'Close sidebar'`), 'Sidebar did not reopen or lost keyboard focus');
    await until(() => ui.evaluate("Boolean(document.querySelector('button[aria-label=Engineering] .lucide-rocket'))"), 'Engineering did not get its release icon');
    await ui.evaluate("document.querySelector('button[aria-label=Engineering]').dispatchEvent(new MouseEvent('contextmenu', {bubbles:true}))");
    await ui.button('Database', 'dialog');
    await until(() => ui.evaluate("Boolean(document.querySelector('button[aria-label=Engineering] .lucide-database'))"), 'Built-in channel icon did not update');
    assert(await ui.evaluate(`[...document.querySelectorAll('.sidebar button')].every(button =>
        !/^(Search|New chat|New direct message)$/i.test(button.ariaLabel || button.textContent.trim()))`));
    const clickAt = async (x, y) => {
        await ui.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await ui.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    };
    const openPalette = async (key = 'p') => {
        const code = `Key${key.toUpperCase()}`;
        await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers: 2 });
        await ui.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers: 2 });
        await until(() => ui.evaluate("document.activeElement?.getAttribute('role') === 'combobox'"),
            `Ctrl+${key.toUpperCase()} did not open and focus search`);
    };
    await openPalette('f');
    await clickAt(4, 95);
    await until(() => ui.evaluate("!document.querySelector('.global-search')"), 'Outside click did not close search');
    const fillSearch = value => ui.fill('.global-search input', value);
    const waitHit = value => until(() => ui.evaluate(`[...document.querySelectorAll('.global-search [role=option]')].some(el => el.innerText.includes(${JSON.stringify(value)}))`), `No local search result for ${value}`);
    const searchEnter = () => ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
    await openPalette();
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await until(() => ui.evaluate("!document.querySelector('.global-search')"), 'Escape did not close search');
    await openPalette();
    await fillSearch('هماهنگي');
    await waitHit(group.display_name);
    await fillSearch('colleague');
    await waitHit('Riley');
    await until(() => ui.evaluate(`(() => {
        const result = [...document.querySelectorAll('.global-search [role=option]')].find(row => row.innerText.includes('Riley'));
        return result?.innerText.includes('@colleague') && result.querySelector('.avatar img')?.naturalWidth === 1;
    })()`), 'DM result did not show the profile name, username, and photo');
    await fillSearch('private message');
    await waitHit('A private message.');
    await fillSearch('internal');
    await waitHit('Internal');
    await searchEnter();
    await until(() => ui.evaluate("Boolean(document.querySelector('button[aria-label=Operations]'))"), 'Search did not expand the sidebar group');
    await ui.button('Internal');
    await openPalette();
    await fillSearch('كتابخانه ١٢٣');
    await waitHit(oldRoot.message);
    await until(() => ui.evaluate("document.querySelector('.global-search-preview .selected-message')?.textContent.includes('۱۲۳')"), 'Search did not preview the full selected message');
    assert(await ui.evaluate(`(() => {
        const preview = document.querySelector('.global-search-preview').textContent;
        const before = preview.indexOf('Before the search preview');
        const selected = preview.indexOf('۱۲۳');
        return before >= 0 && before < selected && selected < preview.indexOf('After the search preview');
    })()`), 'Preview did not include the surrounding conversation in order');
    const contextReads = contextNetworkReads;
    await fillSearch('نشانه پیش نمایش');
    await until(() => ui.evaluate("document.querySelectorAll('.global-search [role=option]').length === 2"), 'Two messages were not returned for keyboard preview');
    const selectedPreview = () => ui.evaluate("document.querySelector('.global-search-preview .selected-message .markdown')?.textContent");
    const initialPreview = await until(selectedPreview, 'Search did not preview the initial selection');
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' });
    const secondPreview = await until(async () => {
        const next = await selectedPreview();
        return next && next !== initialPreview && next;
    }, 'ArrowDown did not update the preview');
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp' });
    await until(async () => await selectedPreview() === initialPreview, 'ArrowUp did not restore the initial preview');
    const fullMessage = 'پایان کامل پیام';
    if (!initialPreview.includes(fullMessage)) {
        assert(secondPreview.includes(fullMessage));
        await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' });
        await until(async () => (await selectedPreview())?.includes(fullMessage), 'Full preview did not load');
    }
    assert(await ui.evaluate("document.querySelector('.global-search-preview .selected-message .markdown strong')?.textContent === 'پایان کامل پیام'"));
    await until(() => ui.evaluate(`(() => {
        const pane = document.querySelector('.global-search-timeline .timeline-inner');
        const incoming = pane.querySelector('[data-post-id=preview-long].incoming');
        const outgoing = pane.querySelector('[data-post-id=preview-short].outgoing');
        return incoming?.querySelector('.message-author')?.textContent === 'Shahin' &&
            incoming.querySelector('.message-avatar img')?.naturalWidth === 1 &&
            outgoing?.querySelector('.message-author')?.textContent === 'You' &&
            Boolean(pane.querySelector('.date-divider'));
    })()`), 'Preview did not use the normal chat timeline with clear sender names and avatars');
    assert(await ui.evaluate(`(() => {
        const timeline = document.querySelector('.global-search-timeline');
        const list = document.querySelector('.global-search-results');
        const initial = timeline.scrollTop;
        timeline.scrollTop += 200;
        return timeline.getBoundingClientRect().left >= list.getBoundingClientRect().right &&
            timeline.scrollTop > initial && document.activeElement?.getAttribute('role') === 'combobox';
    })()`), 'Preview did not scroll independently on the right');
    assert.equal(contextNetworkReads, contextReads, 'Preview made a remote post request');
    await fillSearch('كتابخانه ١٢٣');
    await waitHit(oldRoot.message);
    assert(historyRequests >= 2);
    await searchEnter();
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel [data-post-id=old-root].selected-message'))"), 'Old search hit did not open in context');
    const beforeOpenSync = historyRequests;
    await ui.button('Jump to latest messages');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel [data-post-id=third]'))"), 'Could not return to latest messages');
    assert((await ui.evaluate("window.mattermost.globalSearch('which release')")).data.results.some(item => item.id === 'second'),
        'Messages loaded by opening a chat were not indexed immediately');
    await until(() => historyRequests > beforeOpenSync, 'Opening a chat did not trigger a background history sync');
    await openPalette();
    await fillSearch('گفتوگو');
    await waitHit(oldReply.message);
    await until(() => ui.evaluate("document.querySelector('.global-search-preview header small')?.textContent === 'Thread' && document.querySelector('.global-search-preview').textContent.includes('سلام دنیا')"), 'Reply preview did not include the thread root');
    await searchEnter();
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel [data-post-id=old-reply].selected-message'))"), 'Old reply search hit did not open the thread');
    await ui.button('Close thread');
    await ui.button('Files', '.sidebar-tabs');
    await until(() => ui.evaluate("document.querySelector('nav[aria-label=Files]').textContent.includes('Report.pdf')"),
        'Historical file was not listed');
    assert.deepEqual(await ui.evaluate(`[...document.querySelectorAll('nav[aria-label=Files] .sidebar-file-post')]
        .map(post => [...post.querySelectorAll('.compact-post-files .post-file-name')].map(name => name.textContent))`),
    [['Budget.xlsx'], ['Report.pdf', 'Walkthrough.MP4']], 'Attachments should be grouped by message');
    await until(() => ui.evaluate(`(() => {
        const headers = [...document.querySelectorAll('nav[aria-label=Files] .sidebar-file-header')];
        return headers.map(header => header.querySelector('.conversation-row-title bdi')?.textContent).join(',') === 'Sara,Riley' &&
            headers.every(header => header.querySelector('.avatar img')?.naturalWidth > 0);
    })()`), 'The Files tab did not show each sender’s name and profile photo');
    assert(await ui.evaluate(`(() => {
        const icons = [...document.querySelectorAll('nav[aria-label=Files] .post-file-icon')];
        const expected = ['lucide-file-spreadsheet', 'lucide-file-text', 'lucide-file-video'];
        return icons.length === expected.length &&
            icons.every((icon, index) => icon.querySelector('svg').classList.contains(expected[index])) &&
            new Set(icons.map(icon => getComputedStyle(icon).color)).size === icons.length;
    })()`), 'PDF, spreadsheet, and video files should have distinct icons and colors');
    assert(await ui.evaluate(`(() => {
        const posts = [...document.querySelectorAll('nav[aria-label=Files] .sidebar-file-post')];
        return posts.every(post => post.querySelector('time')?.textContent.trim().endsWith('ago'));
    })()`), 'File rows should have a relative timestamp');
    const sidebarWidth = "document.querySelector('.messenger > .sidebar').getBoundingClientRect().width";
    const widthBeforeThread = await ui.evaluate(sidebarWidth);
    await ui.evaluate("document.querySelector('nav[aria-label=Files] .sidebar-file-header').click()");
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel [data-post-id=old-reply].selected-message'))"),
        'Opening a file post did not jump to its thread reply');
    assert.equal(await ui.evaluate(sidebarWidth), widthBeforeThread, 'Opening a thread resized the sidebar');
    assert.equal(await ui.evaluate("document.querySelector('.sidebar-tabs button[aria-pressed=true]').ariaLabel"), 'Files');
    await ui.button('Download Budget.xlsx', 'nav[aria-label=Files]');
    await ui.waitText('The file could not be downloaded.');
    assert.equal((await ui.evaluate("window.mattermost.fileDownloaded('file-xlsx')")).data, false);
    assert(await ui.evaluate(`(async () => {
        document.querySelector('nav[aria-label=Files] button[aria-label="Download Budget.xlsx"]').click();
        return !(await window.mattermost.saveFile('file-xlsx')).error;
    })()`), 'Retrying the download failed');
    const copyPathButton = 'button[aria-label="Copy path for Budget.xlsx"]';
    await until(() => ui.evaluate(`document.querySelectorAll(${JSON.stringify(copyPathButton)}).length === 2`),
        'The downloaded file was not marked in both Files and the thread');
    assert.equal(await ui.evaluate(`document.querySelectorAll('button[aria-label="Open Budget.xlsx"]').length`), 2,
        'The downloaded filename should open the saved file in both Files and the thread');
    assert.equal((await ui.evaluate("window.mattermost.openDownloadedFile('file-pdf')")).error,
        'The downloaded file is missing.');
    await ui.waitText('Downloaded');
    assert.equal(sheetDownloadRequests, 2, 'Concurrent saves should share one download request');
    const savedFiles = await readdir(downloadDirectory);
    assert.equal(savedFiles.length, 1);
    assert.match(savedFiles[0], /^Budget--[a-f0-9]{32}\.xlsx$/u);
    const savedPath = join(downloadDirectory, savedFiles[0]);
    assert.deepEqual(await readFile(savedPath), sheetBytes);
    await ui.button('Copy path for Budget.xlsx', 'nav[aria-label=Files]');
    await ui.waitText('Path copied');
    await ui.evaluate(`(() => {
        const input = document.createElement('input');
        input.id = 'test-clipboard-paste';
        document.body.append(input);
        input.focus();
    })()`);
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', modifiers: 2,
        windowsVirtualKeyCode: 86, commands: ['Paste'] });
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 2 });
    assert.equal(await ui.evaluate("document.querySelector('#test-clipboard-paste').value"), savedPath);
    await ui.evaluate("document.querySelector('#test-clipboard-paste').remove()");
    await ui.button('Close thread');
    await ui.button('Chats', '.sidebar-tabs');
    await openPalette();
    await fillSearch('گفتوگو');
    await waitHit(oldReply.message);
    delayedChannelLookup = {};
    await searchEnter();
    const finishLookup = await until(() => delayedChannelLookup.release, 'Search did not start a channel lookup');
    await ui.button('General');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel[aria-label=General]'))"), 'General did not open');
    delayedChannelLookup = null;
    finishLookup();
    await pause(200);
    assert(await ui.evaluate("document.querySelector('.channel-panel[aria-label=General]') && !document.querySelector('.thread-panel')"),
        'The delayed search result replaced the newer channel selection');
    const waitPreview = (name, text) => until(() => ui.evaluate(`document.querySelector('button[aria-label=${name}] .conversation-row-detail')?.innerText.includes(${JSON.stringify(text)})`), `Missing preview for ${name}`);
    await waitPreview('Engineering', 'November release');
    await waitPreview('General', 'No messages yet');
    assert(await ui.evaluate("document.querySelector('.channel-category button[aria-expanded=false]').textContent.includes('Internal')"));
    assert(!await ui.evaluate("document.querySelector('button[aria-label=Operations]') !== null"));
    assert(!await ui.evaluate('Boolean(window.require)'));
    await ui.button('Engineering');
    await ui.waitText('Which release are we targeting?');
    await until(() => ui.evaluate(`document.querySelector('.channel-panel .pinned-bar')?.textContent.includes('Build looks good!')`),
        'The pinned message was not shown');
    const messageField = 'textarea[aria-label=Message]';
    await ui.button('Copy message', '.channel-panel [data-post-id=root]');
    await until(() => ui.evaluate("Boolean(document.querySelector('[data-post-id=root] button[aria-label=\"Message copied\"]'))"),
        'Copy action did not confirm success');
    await ui.evaluate(`document.querySelector('${messageField}').focus()`);
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', modifiers: 2,
        windowsVirtualKeyCode: 86, commands: ['Paste'] });
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 2 });
    await until(() => ui.evaluate(`document.querySelector('${messageField}').value === ${JSON.stringify(root.message)}`),
        'Pasting did not reproduce the copied message Markdown');
    await ui.fill(messageField, '');
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp' });
    await until(() => ui.evaluate(`document.querySelector('textarea[aria-label="Edit message"]')?.value === ${JSON.stringify(own.message)}`),
        'Arrow Up did not open the most recent own message for editing');
    await ui.button('Cancel edit');
    await ui.fill(messageField, 'A separate draft');
    await ui.button('Edit message', '[data-post-id=third]');
    await ui.fill('textarea[aria-label="Edit message"]', 'The **November release** checklist was updated.');
    await ui.button('Save edit');
    await until(() => ui.evaluate(`document.querySelector('[data-post-id=third] .markdown')?.textContent.includes('checklist was updated') &&
        document.querySelector('[data-post-id=third] .message-footer span')?.textContent === 'edited'`), 'Saving did not refresh the edited message');
    assert.equal(await ui.evaluate(`document.querySelector('${messageField}').value`), 'A separate draft');
    await ui.fill(messageField, '');
    await ui.evaluate(`document.querySelector('${messageField}').blur()`);
    await ui.button('Change channel icon', '.channel-panel');
    await ui.button('Emoji', 'dialog');
    await ui.button(':heart:', 'dialog');
    await until(() => ui.evaluate(`['.channel-panel .edit-channel-icon', 'button[aria-label=Engineering] .conversation-icon']
        .every(selector => document.querySelector(selector)?.textContent.includes('❤️'))`), 'Emoji did not update in the chat header and sidebar');
    assert(await ui.evaluate("Boolean(document.querySelector('.incoming .bubble') && document.querySelector('.outgoing .bubble'))"));
    assert.equal(await ui.evaluate("document.querySelector('.markdown p').dir"), 'rtl');
    assert.equal(await ui.evaluate("document.querySelector('.markdown .chat-emoji').textContent"), '👍🏻');
    assert.equal(await ui.evaluate("document.querySelector('.markdown code').textContent"), '#code :+1_light_skin_tone:');
    assert.equal(await ui.evaluate("document.querySelector('button[aria-label=\"+1_light_skin_tone: 1 reaction\"] .chat-emoji').textContent"), '👍🏻');
    assert(!await ui.evaluate("Boolean(document.querySelector('[data-post-id=root] button[aria-label=\"Delete message\"]'))"));
    await ui.button('Bookmark message', '[data-post-id=third]');
    await ui.button('Bookmarks');
    await until(() => ui.evaluate("document.querySelector('.sidebar-page:not([inert]) .saved-row')?.textContent.includes('November release')"), 'No bookmark for the message to delete');
    const searchBeforeDelete = await ui.evaluate("window.mattermost.globalSearch('November release')");
    assert(searchBeforeDelete.data.results.some(result => result.id === own.id), 'The message was not indexed before deletion');
    await ui.button('Delete message', '[data-post-id=third]');
    await ui.button('Cancel', 'dialog');
    assert.equal(deleteAttempts, 0);
    await ui.button('Delete message', '[data-post-id=third]');
    await ui.button('Delete message', 'dialog');
    await ui.waitText('Deleting is disabled.');
    assert(!ownDeleted);
    await ui.button('Delete message', 'dialog');
    await until(() => ui.evaluate("!document.querySelector('[data-post-id=third]')"), 'Deleted message did not disappear');
    await ui.waitText('Bookmark a message');
    assert(bookmarkedPost === own, 'The mock must still return the stale bookmark');
    const deletedResults = await ui.evaluate("window.mattermost.globalSearch('November release')");
    assert(!deletedResults.data.results.some(result => result.id === own.id), 'Deleted message still appears in search');
    await ui.button('Chats', '.sidebar-tabs');
    assert.equal(await ui.evaluate("document.querySelector('.markdown strong').textContent"), 'سلام دنیا');
    await until(() => ui.evaluate("document.querySelector('.message-avatar img')?.naturalWidth === 1"), 'Avatar did not load');
    assert.equal(await ui.evaluate("document.querySelector('.chat-tag').textContent"), '@ava');
    assert.equal(await ui.evaluate("document.querySelectorAll('.markdown .chat-tag button').length"), 1);
    const reactionNames = () => ui.evaluate("document.querySelector('.channel-panel [data-post-id=root] .reaction-chip')?.title");
    assert((await reactionNames()).includes('Sara'), 'Reaction did not show a non-author’s name');
    await ui.button('#نسخه');
    await ui.waitText('Messages tagged #نسخه');
    await until(() => ui.evaluate("Boolean(document.querySelector('.tag-results .saved-row'))"), 'Tags returned no results');
    await ui.evaluate("document.querySelector('.tag-results .saved-row').click()");
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel .selected-message'))"), 'Tagged result did not jump');
    await ui.button('Close thread');
    const shortcuts = () => ui.evaluate(`[...document.querySelectorAll('.channel-panel [data-post-id=root] .reaction-shortcut')]
        .map(button => button.ariaLabel)`);
    assert.deepEqual(await shortcuts(), ['Toggle :tada: reaction', 'Toggle :+1: reaction', 'Toggle :heart: reaction']);
    await ui.button('Toggle :+1: reaction', '.channel-panel [data-post-id=root]');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel button[aria-label=\"+1: 2 reactions\"][aria-pressed=true]'))"), 'Reaction did not increment');
    assert((await reactionNames()).includes('You'));
    await ui.button('+1: 2 reactions', '.channel-panel');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel button[aria-label=\"+1: 1 reaction\"][aria-pressed=false]'))"), 'Reaction did not decrement');
    await ui.button('Add reaction', '[data-post-id=root]');
    await until(() => ui.evaluate("document.querySelector('dialog button[aria-label=\":team-mascot:\"] img')?.naturalWidth === 1"), 'Custom emoji did not load');
    await ui.button(':team-mascot:');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel button[aria-label=\"team-mascot: 1 reaction\"]'))"), 'Custom reaction was not added');
    await until(() => ui.evaluate(`document.querySelector('.channel-panel [data-post-id=root] .reaction-shortcut[aria-label="Toggle :team-mascot: reaction"][aria-pressed=true] img')
        ?.naturalWidth === 1`),
        'Custom reaction did not appear as a shortcut');
    await ui.fill(messageField, 'someone@example');
    assert(!await ui.evaluate("Boolean(document.querySelector('.mention-popup'))"));
    await ui.fill(messageField, 'Before @ after');
    await ui.evaluate(`(() => {
        const field = document.querySelector('${messageField}');
        field.blur();
        field.setSelectionRange(8, 8);
        field.focus();
    })()`);
    await until(() => ui.evaluate("document.querySelectorAll('.mention-popup [role=option]').length === 2"), 'Bare @ did not list taggable people');
    await ui.evaluate(`document.querySelector('${messageField}').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}))`);
    await ui.evaluate(`document.querySelector('${messageField}').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))`);
    assert.equal(await ui.evaluate(`document.querySelector('${messageField}').value`), 'Before @sara after');
    await ui.fill('textarea[aria-label=Message]', 'Channel draft');
    await ui.button('1 reply');
    await ui.waitText('I’ll review the notes');
    await ui.fill('textarea[aria-label=Reply]', 'سلام @col');
    await until(() => ui.evaluate("document.querySelector('.thread-panel [role=option]')?.innerText.includes('Riley')"), 'Thread mention suggestions did not load');
    await ui.evaluate("document.querySelector('.thread-panel [role=option]').click()");
    assert.equal(await ui.evaluate("document.querySelector('textarea[aria-label=Reply]').value"), 'سلام @colleague ');
    await ui.button('Add reaction', '.thread-panel [data-post-id=reply]');
    await ui.button(':heart:');
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel button[aria-label=\"heart: 1 reaction\"]'))"), 'Thread reaction was not added');
    await ui.button('Follow thread');
    await until(() => following, 'Following did not sync');
    await ui.fill('textarea[aria-label=Reply]', 'سلام، پاسخ آزمایشی');
    await ui.button('Send reply');
    await ui.waitText('سلام، پاسخ آزمایشی');
    assert.equal(reply.message, 'سلام، پاسخ آزمایشی');
    await waitPreview('Engineering', reply.message);
    await ui.button('Close thread');
    assert.equal(await ui.evaluate("document.querySelector('textarea').value"), 'Channel draft');
    await ui.button('Send message');
    await ui.waitText('Channel draft');
    assert.equal(posted.message, 'Channel draft');
    await waitPreview('Engineering', 'You: Channel draft');
    await ui.button('Bookmark message', '[data-post-id=root]');
    await until(() => bookmarkedPost === root, 'Bookmark did not sync');
    await ui.button('Bookmarks');
    await ui.waitText('Saved messages');
    const openSaved = () => ui.evaluate("document.querySelector('.sidebar-page:not([inert]) .saved-row')?.click()");
    await until(() => ui.evaluate("Boolean(document.querySelector('.sidebar-page:not([inert]) .saved-row'))"), 'No bookmarks in sidebar').catch(async error => {
        console.error(await ui.evaluate("document.querySelector('.sidebar').innerText"), errors);
        throw error;
    });
    await openSaved();
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel .selected-message'))"), 'Bookmark did not highlight the post');
    await ui.button('Remove bookmark', '.thread-panel [data-post-id=root]');
    await ui.waitText('Bookmark a message');
    await ui.button('Close thread');
    await ui.button('Threads');
    await ui.waitText('Followed threads');
    await until(() => ui.evaluate("Boolean(document.querySelector('.sidebar-page:not([inert]) .saved-row'))"), 'No followed thread');
    await openSaved();
    await until(() => threadReadThrough === reply.create_at + 1, 'Reading did not sync');
    liveReply = { ...firstReply, id: 'live-reply', channel_id: channel.id, user_id: other.id, create_at: Date.now(),
        message: 'A reply received while the thread is open.' };
    unread = 1;
    unreadMentions = 1;
    await ui.waitText(liveReply.message);
    await until(() => threadReadThrough === liveReply.create_at + 1 && unread === 0 && unreadMentions === 0,
        'Reading the latest reply did not clear its mention');
    await ui.button('Unread');
    await ui.waitText('No unread threads.');
    await ui.button('Unfollow thread');
    await until(() => !following, 'Unfollow did not sync');
    await ui.button('Delete message', '.thread-panel [data-post-id=new-reply]');
    await ui.button('Delete message', 'dialog');
    await until(() => ui.evaluate("!document.querySelector('[data-post-id=new-reply]') && Boolean(document.querySelector('.thread-panel [data-post-id=reply]'))"),
        'Reply deletion removed the wrong posts');
    liveReply = null;
    await ui.button('Close thread');
    await ui.button('Reply in thread', '.channel-panel [data-post-id=new-post]');
    await until(() => ui.evaluate("Boolean(document.querySelector('.thread-panel [data-post-id=new-post]'))"), 'Own thread did not open');
    await ui.button('Delete message', '.thread-panel [data-post-id=new-post]');
    await ui.waitText('Any replies in its thread will also be removed.');
    await ui.button('Delete message', 'dialog');
    await until(() => ui.evaluate("!document.querySelector('.thread-panel') && !document.querySelector('[data-post-id=new-post]')"),
        'Root deletion did not close its thread');
    await ui.button('Chats', '.sidebar-tabs');
    await waitPreview('Engineering', 'Build looks good!');
    await ui.waitText('Riley');
    await waitPreview('Riley', 'A private message.');
    assert.equal(await ui.evaluate("document.querySelector('button[aria-label=Riley] time')?.textContent"), '2 days ago');
    dmIncoming.create_at = Date.now();
    remoteMessage = true;
    await until(() => ui.evaluate(`document.querySelector('button[aria-label=Riley] .unread-badge')?.textContent === '1' &&
        document.querySelector('.channel-category:last-child h3 .unread-badge')?.textContent === '1' &&
        Boolean(document.querySelector('.sidebar-tabs button[aria-label=Chats] .tab-badge'))`), 'The incoming DM did not show unread badges');
    await until(() => dmActivityChecks > 0, 'Background activity did not look up the incoming message');
    await waitPreview('Riley', dmIncoming.message);
    await cycleSort();
    await until(async () => (await flatOrder())[0] === 'Riley', 'The incoming DM did not move ahead of older channels');
    await cycleSort();
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'n', code: 'KeyN', modifiers: 2 });
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'n', code: 'KeyN', modifiers: 2 });
    await until(() => ui.evaluate(`document.activeElement?.ariaLabel === 'Mattermost username' &&
        document.activeElement.closest('dialog[open]')?.ariaLabel === 'New direct message'`), 'Ctrl+N did not open the direct message dialog');
    await ui.fill('input[aria-label="Mattermost username"]', '@colleague');
    await ui.button('Open');
    await until(() => ui.evaluate("document.querySelector('.channel-panel[aria-label=Riley] .timeline')?.innerText.includes('A private message.')"), 'DM did not open');
    assert(await ui.evaluate("document.activeElement?.matches('.channel-panel[aria-label=Riley] .composer textarea')"),
        'Opening the DM did not focus its composer');
    await ui.fill(messageField, '@');
    await until(() => ui.evaluate("document.querySelector('.mention-popup [role=option]')?.innerText.includes('Riley')"), 'DM members did not load');
    await ui.fill(messageField, '@col');
    await until(() => ui.evaluate("document.querySelector('.mention-popup [role=option]')?.innerText.includes('Riley')"), 'DM search did not find Riley');
    await until(() => dmRead === 2, 'Showing the latest messages did not mark the DM read on Mattermost');
    await until(() => ui.evaluate("!document.querySelector('button[aria-label=Riley] .unread-badge')"), 'The DM unread badge did not clear');
    liveMessage = true;
    dmLive.create_at = Date.now();
    await until(() => ui.evaluate("document.querySelector('.channel-panel .timeline')?.textContent.includes('Message received while the chat is open.')"), 'Open chat did not update automatically');
    assert.equal(await ui.evaluate("document.querySelectorAll('button[aria-label^=Refresh]').length"), 0);
    await ui.button('Search aliases', '.channel-panel');
    await ui.fill('#dm-aliases', 'شاهین\nمیلاد');
    await ui.button('Save aliases', 'dialog');
    await until(() => ui.evaluate("!document.querySelector('.dm-alias-form')"), 'Could not save DM search aliases');
    await openPalette();
    await fillSearch('شاهين');
    await waitHit('Riley');
    await fillSearch('میلاد');
    await waitHit('Riley');
    await fillSearch('ldghn');
    await waitHit('Riley');
    await fillSearch('قهمثغ');
    await waitHit('Riley');
    await ui.button('Close dialog');
    await ui.button('Chats', '.sidebar-tabs');
    await ui.button('Uptime');
    await until(() => ui.evaluate(`(() => {
        const card = document.querySelector('.channel-panel [data-post-id=monitor-alert] .message-attachment');
        return card?.querySelector('a')?.href === 'https://example.com/health' &&
            card.textContent.includes('Healthcheck service went down.') &&
            card.textContent.includes('Connection refused') && card.textContent.includes('12:34');
    })()`), 'Attachment-only uptime alert did not render with its link and fields');
    await waitPreview('Uptime', 'Healthcheck service went down.');
    await openPalette();
    await fillSearch('Connection refused');
    await waitHit('Healthcheck service went down.');
    await until(() => ui.evaluate("document.querySelector('.global-search-preview .message-attachment')?.textContent.includes('12:34')"),
        'Indexed webhook attachment did not render in the search preview');
    await ui.button('Close dialog');
    await ui.button('Exclude messages from search index', '.channel-panel');
    await until(async () => (await ui.evaluate("window.mattermost.searchContext('monitor-alert')")).data === null,
        'Excluding the channel did not remove the message from the index');
    const historyBeforeExclusion = uptimeHistoryRequests;
    await ui.button('General');
    await openPalette();
    await waitHit('Uptime');
    await fillSearch('Connection refused');
    await ui.waitText('No matching conversations or messages.');
    await fillSearch('Uptime');
    await waitHit('Uptime');
    await searchEnter();
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel[aria-label=Uptime] .message-attachment'))"),
        'The excluded chat could not be found and opened');
    assert.equal((await ui.evaluate("window.mattermost.searchContext('monitor-alert')")).data, null);

    await stop();
    historyOffline = true;
    extraTeam = true;
    const previousRequests = historyRequests;
    ui = await launch();
    await ui.waitText('Engineering');
    assert.equal((await ui.evaluate("window.mattermost.fileDownloaded('file-xlsx')")).data, true);
    assert(!(await ui.evaluate("window.mattermost.saveFile('file-xlsx')")).error);
    assert.equal(sheetDownloadRequests, 2, 'A saved file was redownloaded after restart');
    await until(() => ui.evaluate("document.querySelector('button[aria-label=Engineering] .conversation-icon')?.textContent.includes('❤️')"), 'Channel emoji did not persist on restart');
    await ui.evaluate("document.querySelector('button[aria-label=Engineering]').dispatchEvent(new MouseEvent('contextmenu', {bubbles:true}))");
    await ui.button('Use default', 'dialog');
    await until(() => ui.evaluate("Boolean(document.querySelector('button[aria-label=Engineering] .lucide-rocket'))"), 'Default channel icon did not return');
    await until(() => ui.evaluate("document.querySelectorAll('.sidebar-page:not([inert]) select[aria-label=Team] option').length === 2"), 'Team picker did not return with two teams');
    await openPalette();
    await fillSearch('کتاب خانه');
    await waitHit(oldRoot.message);
    assert.equal(historyRequests, previousRequests);
    await fillSearch('November release');
    const { data: deletedSearch } = await ui.evaluate("window.mattermost.globalSearch('November release')");
    assert(!deletedSearch.results.some(result => result.id === 'third'), 'Deleted message still appears in search');
    historyOffline = false;
    oldRootRemoved = true;
    await fillSearch('/rein');
    await waitHit('/reindex');
    const beforeReindex = historyRequests;
    await searchEnter();
    await until(() => ui.evaluate("document.querySelector('.global-search-status')?.textContent.includes('Search index rebuilt.')"),
        'The /reindex command did not complete');
    assert(historyRequests > beforeReindex, 'The command did not backfill conversation history');
    assert.equal(uptimeHistoryRequests, historyBeforeExclusion, 'Reindex fetched history for an excluded chat');
    const afterReindex = await ui.evaluate("window.mattermost.globalSearch('کتاب خانه')");
    assert(!afterReindex.data.results.some(item => item.id === oldRoot.id), 'Reindex retained a message missing from server history');
    await ui.button('Close dialog');
    await openPalette();
    await fillSearch('شاهین');
    await waitHit('Riley');
    await searchEnter();
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel[aria-label=Riley] .timeline .message'))"), 'DM alias did not open the conversation');
    await ui.button('Search aliases', '.channel-panel');
    assert.equal(await ui.evaluate("document.querySelector('#dm-aliases').value"), 'شاهین\nمیلاد');
    await ui.fill('#dm-aliases', '');
    await ui.button('Save aliases', 'dialog');
    await until(() => ui.evaluate("!document.querySelector('.dm-alias-form')"), 'Could not clear DM search aliases');
    const aliasesRemoved = await ui.evaluate("window.mattermost.globalSearch('شاهین')");
    assert(!aliasesRemoved.data.results.some(item => item.channelId === 'dm'), 'Removed alias still matched the DM');
    const originalName = await ui.evaluate("window.mattermost.globalSearch('colleague')");
    assert(originalName.data.results.some(item => item.channelId === 'dm'), 'Removing aliases removed the original name');
    await ui.button('Chats', '.sidebar-tabs');
    await ui.button('Uptime');
    await until(() => ui.evaluate("Boolean(document.querySelector('.channel-panel button[aria-label=\"Index messages for search\"]'))"),
        'Search exclusion did not persist across restarts');
    await ui.button('Index messages for search', '.channel-panel');
    await until(() => uptimeHistoryRequests > historyBeforeExclusion, 'Re-including the channel did not start a backfill');
    await openPalette();
    await fillSearch('Connection refused');
    await waitHit('Healthcheck service went down.');
    await ui.button('Close dialog');

    await ui.button('Engineering');
    await until(() => ui.evaluate("document.activeElement?.matches('.channel-panel[aria-label=Engineering] .composer textarea')"),
        'Switching channels did not focus the new composer');
    await until(() => ui.evaluate(`Boolean(document.querySelector(
        '.channel-panel [data-post-id=root] .reaction-shortcut[aria-label="Toggle :team-mascot: reaction"]'))`),
        'Reaction shortcuts did not persist across restarts');
    const { root: documentNode } = await ui.cdp('DOM.getDocument');
    const { nodeId: picker } = await ui.cdp('DOM.querySelector', {
        nodeId: documentNode.nodeId, selector: '.channel-panel input[type=file][multiple]',
    });
    await ui.cdp('DOM.setFileInputFiles', { nodeId: picker, files: [pickedPhoto] });
    await ui.evaluate(`(() => {
        const files = new DataTransfer();
        const png = Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}), char => char.charCodeAt(0));
        for (const name of ['pasted.png', 'remove.png'])
            files.items.add(new File([png], name, { type: 'image/png' }));
        document.querySelector('.channel-panel textarea').dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: files, bubbles: true, cancelable: true,
        }));
    })()`);
    await ui.waitText('remove.png');
    await ui.button('Remove remove.png', '.channel-panel');
    await until(() => ui.evaluate(`[...document.querySelectorAll('.composer-photo img')].filter(img => img.naturalWidth).length === 2`),
        'Picked and pasted photos did not preview');
    await ui.button('Send message', '.channel-panel');
    await ui.waitText('Photo upload unavailable.');
    assert.equal(await ui.evaluate("document.querySelectorAll('.composer-photo').length"), 2, 'Failed upload discarded the draft photos');
    await ui.button('Send message', '.channel-panel');
    await until(() => ui.evaluate(`[...document.querySelectorAll('.post-photo img')].filter(img => img.naturalWidth).length === 2`),
        'Photo-only message did not display both uploaded photos');
    assert.equal(posted.message, '');
    assert.equal(await ui.evaluate("document.querySelectorAll('.composer-photo').length"), 0);
    assert(await ui.evaluate("document.querySelector('.post-photo > button').getBoundingClientRect().width > 140"));
    assert(await ui.evaluate("Boolean(document.querySelector('.photo-timestamp .photo-album'))"));
    assert.equal(originalPhotoRequests, 0, 'Timeline loaded the original image instead of the preview');
    await ui.button('Open picked.png', '.channel-panel');
    await until(() => ui.evaluate("Boolean(document.querySelector('.photo-viewer[open] img')?.naturalWidth)"),
        'The viewer did not display the original photo');
    assert.equal(originalPhotoRequests, 1);
    await ui.button('Actual size', '.photo-viewer');
    assert(await ui.evaluate("Boolean(document.querySelector('.photo-viewer .actual-size'))"));
    await ui.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(() => ui.evaluate("!document.querySelector('.photo-viewer[open]')"), 'Escape did not close the photo viewer');

    posted = { ...posted, id: 'captioned-photo', message: 'A caption beneath the photo.', file_ids: [uploadedPhotos[0].id],
        metadata: { files: [uploadedPhotos[0]] } };
    await ui.button('Uptime');
    await ui.button('Engineering');
    await ui.waitText(posted.message);
    assert(await ui.evaluate(`(() => {
        const bubble = document.querySelector('[data-post-id=captioned-photo] .photo-bubble');
        const photo = bubble.querySelector('.post-photo > button').getBoundingClientRect();
        const caption = bubble.querySelector('.markdown').getBoundingClientRect();
        return photo.bottom <= caption.top && Math.abs(photo.width - bubble.clientWidth) <= 1 &&
            Math.abs(photo.width / photo.height - 4 / 3) < 0.02 &&
            getComputedStyle(bubble.querySelector('.message-footer')).position !== 'absolute';
    })()`), 'A captioned photo should fill the bubble at its original aspect ratio, with the caption and time below');

    assert.equal(signIns, 1);
    const saved = await readFile(`${profile}/session.enc`);
    assert(!saved.includes('fake-mattermost-token'));
    await ui.button('Sign out');
    await ui.waitText('Sign in to Mattermost');
    assert.deepEqual(await readdir(`${profile}/search`), []);
    assert(revoked);
    assert.deepEqual(errors.map(error => error.message), []);
    console.log('PASS: Electron smoke test including photo attachments, unread badges, editing, channel sorting, and search');
} finally {
    delayedChannelLookup?.release?.();
    await stop();
    server.close();
}
