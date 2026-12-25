const { contextBridge, ipcRenderer } = require('electron');

const operations = [
    'restore', 'signIn', 'signOut', 'teams', 'channels', 'directs', 'startDirect',
    'messages', 'send', 'openLink',
    'categories', 'channel', 'bookmarks', 'bookmark', 'followedThreads', 'followThread', 'readThread',
    'profileImage', 'emojiImage', 'customEmoji', 'react', 'searchTag',
    'mentionUsers', 'latestPost', 'deletePost', 'globalSearch', 'reindexSearch', 'searchPost', 'searchContext', 'syncDmAliases',
    'syncMessageIndexExclusions', 'copyMessage', 'editPost', 'activity', 'conversationView', 'readChannel',
    'photoPreview', 'photoOriginal', 'fileDownloaded', 'saveFile', 'openDownloadedFile', 'copyFilePath',
    'pinnedPosts', 'pinPost', 'filePosts',
];

function subscribe(name, callback) {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(name, listener);
    return () => ipcRenderer.removeListener(name, listener);
}

contextBridge.exposeInMainWorld('mattermost', {
    ...Object.fromEntries(operations.map(name => [name, (...args) => ipcRenderer.invoke(`mattermost:${name}`, ...args)])),
    onActivityChanged: callback => subscribe('mattermost:activityChanged', callback),
    onFileDownloadChanged: callback => subscribe('mattermost:fileDownloadChanged', callback),
    onOpenConversation: callback => subscribe('mattermost:openConversation', callback),
});
