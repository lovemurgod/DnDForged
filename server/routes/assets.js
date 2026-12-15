import express from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import {
    ASSETS_DIR,
    isAuthorizedGmOrSecret,
    isValidAssetPath,
    verifyGmOrSecret,
    verifyPlayerOrGmSession,
    onDatabaseDirectoryChanged
} from '../state.js';
import { processMediaUrl } from './media.js';
import { atomicWriteFileSync } from '../../utils.js';

export const assetsRouter = express.Router();

// Custom storage for assets to support subfolders, nested hierarchies, and batch uploads
const assetStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const isGm = isAuthorizedGmOrSecret(req);
        let targetPath = ASSETS_DIR;
        if (!isGm) {
            targetPath = path.join(ASSETS_DIR, 'players');
        } else {
            const folderPath = req.query.folderPath || (req.body && req.body.folderPath);
            const relPath = req.query.relativePath || (req.body && req.body.relativePath);

            if (folderPath) {
                targetPath = path.join(ASSETS_DIR, folderPath);
            }
            if (relPath) {
                const relDir = path.dirname(relPath);
                if (relDir && relDir !== '.') {
                    targetPath = path.join(targetPath, relDir);
                }
            }
        }

        if (!isValidAssetPath(targetPath, ASSETS_DIR)) {
            return cb(new Error('Invalid destination path'));
        }

        if (!fs.existsSync(targetPath)) {
            fs.mkdirSync(targetPath, { recursive: true });
        }
        cb(null, targetPath);
    },
    filename: (req, file, cb) => {
        const isGm = isAuthorizedGmOrSecret(req);
        let originalName = file.originalname;
        if (isGm && (req.query.relativePath || (req.body && req.body.relativePath))) {
            originalName = path.basename(req.query.relativePath || req.body.relativePath);
        }
        let safeName = originalName.replace(/[\/\\?%*:|"<>]/g, '_');
        if (file.fieldname === 'thumb' && req._lastUploadedSafeName) {
            safeName = `${req._lastUploadedSafeName}.thumb.webp`;
        } else if (!isGm) {
            const targetDir = path.resolve(ASSETS_DIR, 'players');
            const candidate = path.resolve(targetDir, safeName);
            if (fs.existsSync(candidate)) {
                const ext = path.extname(safeName);
                const base = path.basename(safeName, ext);
                safeName = `${base}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
            }
        }
        if (file.fieldname !== 'thumb') {
            req._lastUploadedSafeName = safeName;
        }
        cb(null, safeName);
    }
});
const ALLOWED_ASSET_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.webm', '.mp4']);
const ALLOWED_GM_ASSET_MEDIA_EXTS = new Set([...ALLOWED_ASSET_MEDIA_EXTS, '.svg']);
const PLAYER_UPLOAD_MAX_BYTES = 15 * 1024 * 1024; // 15 MB cap for players
const GM_UPLOAD_MAX_BYTES = 250 * 1024 * 1024; // 250 MB cap for GMs

function isSafeAssetMediaUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/assets/') || trimmed.startsWith('/vtt-uploads/') || trimmed.startsWith('/img/')) {
        return true;
    }
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

const assetUpload = multer({
    storage: assetStorage,
    limits: { fileSize: GM_UPLOAD_MAX_BYTES },
    fileFilter: (req, file, cb) => {
        const isGm = isAuthorizedGmOrSecret(req);
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mime = String(file.mimetype || '').toLowerCase();
        const allowedExts = isGm ? ALLOWED_GM_ASSET_MEDIA_EXTS : ALLOWED_ASSET_MEDIA_EXTS;
        const isSafeMime =
            mime === 'image/png' ||
            mime === 'image/jpeg' ||
            mime === 'image/webp' ||
            mime === 'image/gif' ||
            mime === 'video/webm' ||
            mime === 'video/mp4' ||
            (isGm && mime === 'image/svg+xml') ||
            ((!mime || mime === 'application/octet-stream') && ALLOWED_ASSET_MEDIA_EXTS.has(ext));
        if (!allowedExts.has(ext) || !isSafeMime) {
            return cb(new Error('Invalid file type: only supported image/video media files are allowed'));
        }
        cb(null, true);
    }
});

const playerAssetUpload = multer({
    storage: assetStorage,
    limits: { fileSize: PLAYER_UPLOAD_MAX_BYTES, files: 10 },
    fileFilter: assetUpload.fileFilter
});

// Recursively get directory structure for assets (async to avoid blocking event loop)
async function getAssetTree(dirPath, relativePath = '') {
    const result = {
        name: path.basename(dirPath) === 'assets' && relativePath === '' ? 'Root' : path.basename(dirPath),
        path: relativePath,
        type: 'folder',
        children: []
    };
    const items = await fs.promises.readdir(dirPath, { withFileTypes: true });
    const thumbNames = new Set();
    for (const item of items) {
        if (item.isFile() && item.name.endsWith('.thumb.webp')) {
            thumbNames.add(item.name);
        }
    }
    for (const item of items) {
        if (item.name === '_urls.json' || (item.isFile() && item.name.endsWith('.thumb.webp'))) continue; // Skip metadata & companion thumbnails

        if (item.isDirectory()) {
            result.children.push(
                await getAssetTree(
                    path.join(dirPath, item.name),
                    path.join(relativePath, item.name).replace(/\\/g, '/')
                )
            );
        } else {
            const relItemPath = path.join(relativePath, item.name).replace(/\\/g, '/');
            const entry = {
                name: item.name,
                path: relItemPath,
                type: 'file',
                url: `/assets/${relItemPath}`
            };
            const thumbFileName = `${item.name}.thumb.webp`;
            if (thumbNames.has(thumbFileName)) {
                entry.thumbUrl = `/assets/${path.join(relativePath, thumbFileName).replace(/\\/g, '/')}`;
            }
            result.children.push(entry);
        }
    }

    // Load URLs
    const urlsFile = path.join(dirPath, '_urls.json');
    try {
        const raw = await fs.promises.readFile(urlsFile, 'utf8');
        const urls = JSON.parse(raw);
        for (const u of urls) {
            result.children.push(u);
        }
    } catch (e) {}
    return result;
}

let cachedAssetTree = null;
let assetTreeDirty = true;

export function invalidateAssetTree() {
    assetTreeDirty = true;
    cachedAssetTree = null;
}

onDatabaseDirectoryChanged(() => {
    invalidateAssetTree();
});

// Get asset gallery tree
assetsRouter.get('/assets', verifyPlayerOrGmSession, async (req, res) => {
    try {
        if (!assetTreeDirty && cachedAssetTree) {
            return res.json(cachedAssetTree);
        }
        cachedAssetTree = await getAssetTree(ASSETS_DIR);
        assetTreeDirty = false;
        res.json(cachedAssetTree);
    } catch (err) {
        console.error('[Assets] Failed listing assets:', err);
        res.status(500).json({ error: 'Failed to load asset tree' });
    }
});

// Create new folder in assets
assetsRouter.post('/assets/folder', verifyGmOrSecret, (req, res) => {
    const { folderPath } = req.body;
    if (!folderPath) return res.status(400).json({ error: 'folderPath required' });
    const targetPath = path.join(ASSETS_DIR, folderPath);
    if (!isValidAssetPath(targetPath, ASSETS_DIR)) return res.status(403).json({ error: 'Invalid path' });
    if (!fs.existsSync(targetPath)) {
        fs.mkdirSync(targetPath, { recursive: true });
    }
    invalidateAssetTree();
    res.json({ success: true, path: folderPath });
});

// Upload batch assets (GMs upload to chosen folder; players require active session, safe media types & 15 MB cap)
assetsRouter.post('/assets/upload', verifyPlayerOrGmSession, (req, res) => {
    const uploader = isAuthorizedGmOrSecret(req) ? assetUpload : playerAssetUpload;
    uploader.any()(req, res, (err) => {
        if (err) {
            return res.status(400).json({ error: err.message || 'Upload rejected' });
        }
        const files = req.files || (req.file ? [req.file] : []);
        if (files.length === 0) return res.status(400).json({ error: 'No file provided' });

        if (!isAuthorizedGmOrSecret(req)) {
            const oversized = files.find((f) => f.size > PLAYER_UPLOAD_MAX_BYTES);
            if (oversized) {
                for (const f of files) {
                    try {
                        fs.unlinkSync(f.path);
                    } catch (_) {}
                }
                return res.status(413).json({ error: 'Player upload exceeds 15 MB limit' });
            }
        }

        invalidateAssetTree();

        const primaryFiles = files.filter((f) => f.fieldname !== 'thumb');
        const results = (primaryFiles.length > 0 ? primaryFiles : files).map((file) => {
            const relPath = path.relative(ASSETS_DIR, file.path).replace(/\\/g, '/');
            return {
                url: `/assets/${relPath}`,
                name: file.filename,
                originalName: file.originalname,
                size: file.size,
                path: relPath
            };
        });

        res.json({
            success: true,
            count: results.length,
            files: results,
            url: results[0].url,
            name: results[0].name
        });
    });
});

// Add external URL asset
assetsRouter.post('/assets/url', verifyGmOrSecret, async (req, res) => {
    const { url, name, folderPath } = req.body;
    if (!url) return res.status(400).json({ error: 'URL required' });

    const finalUrl = await processMediaUrl(url);

    const targetDir = folderPath ? path.join(ASSETS_DIR, folderPath) : ASSETS_DIR;
    if (!isValidAssetPath(targetDir, ASSETS_DIR)) return res.status(403).json({ error: 'Invalid path' });
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

    const urlsFile = path.join(targetDir, '_urls.json');
    let urls = [];
    if (fs.existsSync(urlsFile)) {
        urls = JSON.parse(fs.readFileSync(urlsFile, 'utf8'));
    }

    const newAsset = {
        name: name || 'External URL',
        url: finalUrl,
        type: 'url',
        path: folderPath ? `${folderPath}/${name || 'External URL'}` : name || 'External URL'
    };
    urls.push(newAsset);
    atomicWriteFileSync(urlsFile, JSON.stringify(urls, null, 2));

    invalidateAssetTree();
    res.json(newAsset);
});

// Delete assets
assetsRouter.post('/assets/delete', verifyGmOrSecret, (req, res) => {
    const { path: relPath, isUrl, folderPath, name, items } = req.body;
    const toDelete = Array.isArray(items) ? items : [{ path: relPath, isUrl, folderPath, name }];

    try {
        for (const item of toDelete) {
            if (item.isUrl) {
                const targetDir = item.folderPath ? path.join(ASSETS_DIR, item.folderPath) : ASSETS_DIR;
                if (!isValidAssetPath(targetDir, ASSETS_DIR)) continue;
                const urlsFile = path.join(targetDir, '_urls.json');
                if (fs.existsSync(urlsFile)) {
                    let urls = JSON.parse(fs.readFileSync(urlsFile, 'utf8'));
                    urls = urls.filter((u) => u.name !== item.name && u.url !== item.url);
                    atomicWriteFileSync(urlsFile, JSON.stringify(urls, null, 2));
                }
            } else if (item.path) {
                const targetPath = path.join(ASSETS_DIR, item.path);
                if (!isValidAssetPath(targetPath, ASSETS_DIR)) continue;
                if (fs.existsSync(targetPath)) {
                    if (fs.statSync(targetPath).isDirectory()) {
                        fs.rmSync(targetPath, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(targetPath);
                    }
                }
            }
        }
        invalidateAssetTree();
        return res.json({ success: true });
    } catch (err) {
        console.error('[Assets] Delete error:', err);
        return res.status(500).json({ error: 'Failed to delete asset' });
    }
});

// Rename / edit asset
assetsRouter.post('/assets/edit', verifyGmOrSecret, (req, res) => {
    const { path: oldRelPath, newName, isUrl, folderPath, oldName, newUrl } = req.body;
    if (!newName) return res.status(400).json({ error: 'New name required' });

    try {
        if (isUrl) {
            const targetDir = folderPath ? path.join(ASSETS_DIR, folderPath) : ASSETS_DIR;
            if (!isValidAssetPath(targetDir, ASSETS_DIR)) return res.status(403).json({ error: 'Invalid path' });
            const urlsFile = path.join(targetDir, '_urls.json');
            if (fs.existsSync(urlsFile)) {
                let urls = JSON.parse(fs.readFileSync(urlsFile, 'utf8'));
                const idx = urls.findIndex((u) => u.name === oldName);
                if (idx !== -1) {
                    if (newUrl !== undefined && newUrl !== '' && !isSafeAssetMediaUrl(newUrl)) {
                        return res.status(400).json({ error: 'Invalid asset URL scheme' });
                    }
                    urls[idx].name = newName;
                    if (newUrl) urls[idx].url = newUrl.trim();
                    urls[idx].path = folderPath ? `${folderPath}/${newName}` : newName;
                    atomicWriteFileSync(urlsFile, JSON.stringify(urls, null, 2));
                }
            }
            invalidateAssetTree();
            return res.json({ success: true });
        } else {
            const oldPath = path.join(ASSETS_DIR, oldRelPath);
            const parentDir = path.dirname(oldPath);
            const newPath = path.join(parentDir, newName);

            if (!isValidAssetPath(oldPath, ASSETS_DIR) || !isValidAssetPath(newPath, ASSETS_DIR))
                return res.status(403).json({ error: 'Invalid path' });
            if (fs.existsSync(oldPath)) {
                fs.renameSync(oldPath, newPath);
            }
            invalidateAssetTree();
            return res.json({ success: true });
        }
    } catch (err) {
        console.error('[Assets] Delete error:', err);
        return res.status(500).json({ error: 'Failed to delete asset' });
    }
});

// Move assets
assetsRouter.post('/assets/move', verifyGmOrSecret, (req, res) => {
    const { items, targetFolder } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Items array required' });
    }

    const destDir = targetFolder && targetFolder !== 'Root' ? path.join(ASSETS_DIR, targetFolder) : ASSETS_DIR;
    if (!isValidAssetPath(destDir, ASSETS_DIR)) return res.status(403).json({ error: 'Invalid target folder' });
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }

    try {
        for (const item of items) {
            if (item.isUrl) {
                // Remove from source folder's _urls.json
                const srcDir = item.folderPath ? path.join(ASSETS_DIR, item.folderPath) : ASSETS_DIR;
                if (isValidAssetPath(srcDir, ASSETS_DIR)) {
                    const srcUrlsFile = path.join(srcDir, '_urls.json');
                    if (fs.existsSync(srcUrlsFile)) {
                        let urls = JSON.parse(fs.readFileSync(srcUrlsFile, 'utf8'));
                        urls = urls.filter((u) => u.name !== item.name && u.url !== item.url);
                        atomicWriteFileSync(srcUrlsFile, JSON.stringify(urls, null, 2));
                    }
                }
                // Add to destDir _urls.json
                const destUrlsFile = path.join(destDir, '_urls.json');
                let destUrls = [];
                if (fs.existsSync(destUrlsFile)) {
                    destUrls = JSON.parse(fs.readFileSync(destUrlsFile, 'utf8'));
                }
                destUrls.push({
                    name: item.name,
                    url: item.url,
                    type: 'url',
                    path: targetFolder && targetFolder !== 'Root' ? `${targetFolder}/${item.name}` : item.name
                });
                atomicWriteFileSync(destUrlsFile, JSON.stringify(destUrls, null, 2));
            } else if (item.path) {
                const oldPath = path.join(ASSETS_DIR, item.path);
                if (!isValidAssetPath(oldPath, ASSETS_DIR) || !fs.existsSync(oldPath)) continue;

                const baseName = path.basename(oldPath);
                let newPath = path.join(destDir, baseName);
                if (oldPath === newPath) continue;
                if (path.resolve(destDir).startsWith(path.resolve(oldPath) + path.sep)) continue; // Can't move folder into itself

                // Auto-rename if destination already contains a file with this name
                if (fs.existsSync(newPath) && !fs.statSync(oldPath).isDirectory()) {
                    const parsed = path.parse(baseName);
                    let candidate = baseName;
                    let counter = 1;
                    while (fs.existsSync(path.join(destDir, candidate))) {
                        candidate = `${parsed.name} (${counter})${parsed.ext}`;
                        counter++;
                    }
                    newPath = path.join(destDir, candidate);
                }

                fs.renameSync(oldPath, newPath);
            }
        }
        invalidateAssetTree();
        res.json({ success: true });
    } catch (err) {
        console.error('Asset move error:', err);
        res.status(500).json({ error: 'Failed to move assets' });
    }
});
