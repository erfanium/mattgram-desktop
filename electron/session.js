import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { app, safeStorage } from 'electron';

function filename() {
    return join(app.getPath('userData'), 'session.enc');
}

function hasKeyring() {
    return safeStorage.isEncryptionAvailable() &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
}

function decode(value) {
    const session = JSON.parse(value);
    if (typeof session?.server !== 'string' || typeof session?.token !== 'string' || !session.token)
        throw new Error('The saved session is invalid.');
    return session;
}

export async function loadSession() {
    const value = await readFile(filename()).catch(error => {
        if (error.code !== 'ENOENT')
            throw error;
    });
    if (!value)
        return null;
    if (!hasKeyring())
        throw new Error('Unlock your system keyring to restore the saved session.');
    return decode(safeStorage.decryptString(value));
}

export async function saveSession(session) {
    if (!hasKeyring())
        throw new Error('A secure desktop keyring is unavailable.');
    const temp = `${filename()}.tmp`;
    try {
        await writeFile(temp, safeStorage.encryptString(JSON.stringify(session)), { mode: 0o600 });
        await rename(temp, filename());
    } finally {
        await rm(temp, { force: true });
    }
}

export async function clearSession() {
    await rm(filename(), { force: true });
}
