import path from 'path';
import { pathToFileURL } from 'url';
import { isValidAssetPath } from '../utils.js';

const approvedDialogPaths = new Set();
const MAX_APPROVED_PATHS = 500;

/**
 * Records a user-selected file or directory path from a native Electron dialog.
 * @param {string} targetPath
 */
export function approveDialogPath(targetPath) {
    if (typeof targetPath !== 'string' || !targetPath.trim()) return;
    const resolved = path.resolve(targetPath);
    if (approvedDialogPaths.size >= MAX_APPROVED_PATHS) {
        const first = approvedDialogPaths.values().next().value;
        approvedDialogPaths.delete(first);
    }
    approvedDialogPaths.add(resolved);
}

/**
 * Records an array of user-selected paths from a native Electron dialog.
 * @param {string[]} paths
 */
export function approveDialogPaths(paths) {
    if (!Array.isArray(paths)) return;
    for (const p of paths) {
        approveDialogPath(p);
    }
}

/**
 * Clears all approved dialog paths (primarily for testing).
 */
export function clearApprovedDialogPaths() {
    approvedDialogPaths.clear();
}

/**
 * Validates that a renderer-supplied filesystem path was either explicitly chosen
 * via a native dialog or resides within an allowed application data directory.
 * @param {string} targetPath
 * @param {string[]} allowedBaseDirs
 * @returns {boolean}
 */
export function isAuthorizedFilesystemPath(targetPath, allowedBaseDirs = []) {
    if (typeof targetPath !== 'string' || !targetPath.trim() || targetPath.includes('\0')) {
        return false;
    }
    const resolved = path.resolve(targetPath);
    if (approvedDialogPaths.has(resolved)) {
        return true;
    }
    for (const baseDir of allowedBaseDirs) {
        if (typeof baseDir === 'string' && baseDir.trim() && isValidAssetPath(resolved, path.resolve(baseDir))) {
            return true;
        }
    }
    return false;
}

/**
 * Validates that an IPC event originates from an authorized Electron BrowserWindow
 * and an expected local UI/VTT origin.
 * @param {object} event
 * @param {object} opts
 */
export function assertAuthorizedIpcSender(
    event,
    {
        mainWindow = null,
        vttWin = null,
        presentationWindow = null,
        allowVtt = false,
        uiDir = '',
        vttDir = '',
        activePort = 3000
    } = {}
) {
    const sender = event?.sender;
    if (!sender) {
        throw new Error('Unauthorized IPC sender: missing sender');
    }

    const isMain = Boolean(mainWindow && !mainWindow.isDestroyed?.() && sender === mainWindow.webContents);
    const isVtt = Boolean(vttWin && !vttWin.isDestroyed?.() && sender === vttWin.webContents);
    const isPres = Boolean(
        presentationWindow && !presentationWindow.isDestroyed?.() && sender === presentationWindow.webContents
    );

    if (!isMain && !(allowVtt && (isVtt || isPres))) {
        throw new Error('Unauthorized IPC sender: window not permitted for this channel');
    }

    const frameUrl = String(event?.senderFrame?.url || sender.getURL?.() || '');
    if (!frameUrl) {
        throw new Error('Unauthorized IPC sender: missing frame URL');
    }

    const allowedLocalHttp = [
        `http://localhost:${activePort}/`,
        `http://127.0.0.1:${activePort}/`,
        `https://localhost:${activePort}/`,
        `https://127.0.0.1:${activePort}/`
    ];
    if (allowedLocalHttp.some((prefix) => frameUrl.startsWith(prefix) || frameUrl === prefix.slice(0, -1))) {
        return true;
    }

    if (uiDir) {
        const uiHref = pathToFileURL(path.resolve(uiDir)).href;
        if (frameUrl.startsWith(uiHref)) return true;
    }
    if (allowVtt && vttDir) {
        const vttHref = pathToFileURL(path.resolve(vttDir)).href;
        if (frameUrl.startsWith(vttHref)) return true;
    }

    throw new Error(`Unauthorized IPC sender origin: ${frameUrl}`);
}
