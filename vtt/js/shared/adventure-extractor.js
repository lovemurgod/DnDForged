/**
 * Shared 5eTools Adventure Map & Handout Extractor.
 * Extracts normalized handouts and gendata-maps compatible map catalogs from
 * raw 5eTools adventure JSON files (e.g., adventure-cos.json).
 */

function cleanTags(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .replace(/\{@5etools\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@link\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@b\s+([^}]+)\}/gi, '<strong>$1</strong>')
        .replace(/\{@i\s+([^}]+)\}/gi, '<em>$1</em>')
        .replace(/\{@u\s+([^}]+)\}/gi, '<u>$1</u>')
        .replace(/\{@s\s+([^}]+)\}/gi, '<s>$1</s>')
        .replace(/\{@note\s+([^}]+)\}/gi, '<em class="text-muted">Note: $1</em>')
        .replace(
            /\{@creature\s+([^}|]+)(?:\|[^}]*)?\}/gi,
            '<span class="compendium-ref" data-type="creature" data-name="$1">$1</span>'
        )
        .replace(
            /\{@spell\s+([^}|]+)(?:\|[^}]*)?\}/gi,
            '<span class="compendium-ref" data-type="spell" data-name="$1">$1</span>'
        )
        .replace(
            /\{@item\s+([^}|]+)(?:\|[^}]*)?\}/gi,
            '<span class="compendium-ref" data-type="item" data-name="$1">$1</span>'
        )
        .replace(
            /\{@condition\s+([^}|]+)(?:\|[^}]*)?\}/gi,
            '<span class="compendium-ref" data-type="condition" data-name="$1">$1</span>'
        )
        .replace(/\{@skill\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@sense\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@action\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@(?:dice|damage|d20)\s+([^}|]+)(?:\|[^}]*)?\}/gi, '{@dice $1}')
        .replace(/\{@[a-zA-Z0-9_-]+\s+([^}|]+)(?:\|[^}]*)?\}/g, '$1');
}

function cleanTagsPlain(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .replace(/\{@5etools\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@link\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@[a-zA-Z0-9_-]+\s+([^}|]+)(?:\|[^}]*)?\}/g, '$1')
        .replace(/<\/?[^>]+(>|$)/g, '');
}

function renderEntriesToHtml(entries) {
    if (!entries) return '';
    if (typeof entries === 'string') return `<p>${cleanTags(entries)}</p>`;
    if (Array.isArray(entries)) return entries.map(renderEntriesToHtml).filter(Boolean).join('');
    if (typeof entries === 'object') {
        if (entries.type === 'inset' || entries.type === 'insetReadaloud') {
            const titleHtml = entries.name ? `<h4>${cleanTags(entries.name)}</h4>` : '';
            const bodyHtml = entries.entries ? renderEntriesToHtml(entries.entries) : '';
            const cls = entries.type === 'insetReadaloud' ? 'rd__b-readaloud' : 'rd__b-inset';
            return `<div class="${cls}">${titleHtml}${bodyHtml}</div>`;
        }
        if (entries.type === 'section' || entries.type === 'entries') {
            const titleHtml = entries.name ? `<h3>${cleanTags(entries.name)}</h3>` : '';
            const bodyHtml = entries.entries ? renderEntriesToHtml(entries.entries) : '';
            return `${titleHtml}${bodyHtml}`;
        }
        if (entries.type === 'list' && Array.isArray(entries.items)) {
            const itemsHtml = entries.items
                .map((it) => `<li>${typeof it === 'string' ? cleanTags(it) : renderEntriesToHtml(it)}</li>`)
                .join('');
            return `<ul>${itemsHtml}</ul>`;
        }
        if (entries.type === 'quote') {
            const bodyHtml = entries.entries ? renderEntriesToHtml(entries.entries) : '';
            const byHtml = entries.by ? `<footer class="blockquote-footer">${cleanTags(entries.by)}</footer>` : '';
            return `<blockquote>${bodyHtml}${byHtml}</blockquote>`;
        }
        if (entries.type === 'table') {
            const cap = entries.caption ? `<caption>${cleanTags(entries.caption)}</caption>` : '';
            const head = Array.isArray(entries.colLabels)
                ? `<thead><tr>${entries.colLabels.map((c) => `<th>${cleanTags(c)}</th>`).join('')}</tr></thead>`
                : '';
            const rows = Array.isArray(entries.rows)
                ? `<tbody>${entries.rows
                      .map(
                          (r) =>
                              `<tr>${(Array.isArray(r) ? r : r?.row || [])
                                  .map(
                                      (cell) =>
                                          `<td>${cleanTags(typeof cell === 'string' ? cell : String(cell ?? ''))}</td>`
                                  )
                                  .join('')}</tr>`
                      )
                      .join('')}</tbody>`
                : '';
            return `<table class="table table-sm">${cap}${head}${rows}</table>`;
        }
        if (entries.entries) return renderEntriesToHtml(entries.entries);
    }
    return '';
}

function getAdventureChapters(rawJson) {
    if (!rawJson || typeof rawJson !== 'object') return [];
    if (Array.isArray(rawJson.data)) return rawJson.data;
    if (Array.isArray(rawJson.adventureData)) {
        if (rawJson.adventureData[0]?.data && Array.isArray(rawJson.adventureData[0].data)) {
            return rawJson.adventureData[0].data;
        }
        return rawJson.adventureData;
    }
    if (Array.isArray(rawJson.entries)) return rawJson.entries;
    return [];
}

function getAdventureMeta(rawJson, sourceCode, meta = {}) {
    const advEntry = Array.isArray(rawJson?.adventure) ? rawJson.adventure[0] : null;
    const id = String(meta.id || meta.code || advEntry?.id || advEntry?.source || sourceCode || 'ADV').toUpperCase();
    const name = String(
        meta.name || advEntry?.name || rawJson?._meta?.sources?.[0]?.full || `Adventure (${id})`
    ).trim();
    return {
        id,
        name,
        source: id,
        published: advEntry?.published || '',
        author: advEntry?.author || meta.author || '',
        storyline: advEntry?.storyline || ''
    };
}

/**
 * Extract normalized handouts and catalog metadata from a raw 5eTools adventure JSON.
 * @param {object} rawJson
 * @param {string} sourceCode
 * @param {object} [meta]
 * @returns {{ catalogEntry: object, handouts: Array<object> }}
 */
export function extractHandoutsFromAdventure(rawJson, sourceCode, meta = {}) {
    const resolvedMeta = getAdventureMeta(rawJson, sourceCode, meta);
    const sourceKey = resolvedMeta.id.toLowerCase();
    const sourceName = resolvedMeta.name;
    const chapters = getAdventureChapters(rawJson);
    const handouts = [];

    function walk(entry, currentChapter, depth = 0) {
        if (!entry) return;
        if (Array.isArray(entry)) {
            for (const e of entry) walk(e, currentChapter, depth);
            return;
        }
        if (typeof entry !== 'object') return;

        let chapterName = currentChapter;
        if (entry.type === 'section' && entry.name) {
            chapterName = cleanTagsPlain(entry.name);
        }

        if (entry.type === 'image' && entry.href) {
            let imgPath = '';
            if (entry.href.type === 'internal' && entry.href.path) {
                imgPath = `img/${entry.href.path}`;
            } else if (entry.href.url) {
                imgPath = entry.href.url;
            }
            if (imgPath) {
                const title = cleanTagsPlain(entry.title || entry.caption || `${chapterName} Illustration`);
                handouts.push({
                    id: `ho_${sourceKey}_img_${handouts.length}`,
                    title,
                    type: 'image',
                    url: imgPath,
                    folder: sourceName,
                    subfolder: chapterName,
                    chapter: chapterName,
                    html: entry.caption ? `<p><em>${cleanTags(entry.caption)}</em></p>` : '',
                    desc: entry.caption ? cleanTagsPlain(entry.caption) : '',
                    source: resolvedMeta.id
                });
            }
        }

        if (entry.type === 'inset' || entry.type === 'insetReadaloud') {
            const rawTitle = entry.name || (entry.type === 'insetReadaloud' ? 'Read-Aloud Note' : 'Module Inset');
            const title = cleanTagsPlain(rawTitle);
            const htmlContent = renderEntriesToHtml(entry);
            const descContent = Array.isArray(entry.entries)
                ? entry.entries
                      .filter((e) => typeof e === 'string')
                      .map(cleanTagsPlain)
                      .join('\n\n')
                : '';
            handouts.push({
                id: `ho_${sourceKey}_ins_${handouts.length}`,
                title,
                type: 'inset',
                url: '',
                folder: sourceName,
                subfolder: chapterName,
                chapter: chapterName,
                html: htmlContent,
                desc: descContent,
                source: resolvedMeta.id
            });
        }

        if (entry.type === 'section' && entry.name && entry.entries && depth <= 1) {
            const title = cleanTagsPlain(entry.name);
            const htmlContent = renderEntriesToHtml({
                type: 'section',
                name: entry.name,
                entries: entry.entries
            });
            handouts.push({
                id: `ho_${sourceKey}_sty_${handouts.length}`,
                title,
                type: 'story',
                url: '',
                folder: sourceName,
                subfolder: chapterName,
                chapter: chapterName,
                html: htmlContent,
                desc: '',
                source: resolvedMeta.id
            });
        }

        if (entry.entries) walk(entry.entries, chapterName, depth + 1);
        if (entry.items) walk(entry.items, chapterName, depth + 1);
        if (entry.tables) walk(entry.tables, chapterName, depth + 1);
    }

    walk(chapters, 'General Overview', 0);

    const catalogEntry = {
        id: resolvedMeta.id,
        name: sourceName,
        source: resolvedMeta.id,
        type: 'adventure',
        published: resolvedMeta.published,
        author: resolvedMeta.author,
        storyline: resolvedMeta.storyline,
        cover: '',
        handoutCount: handouts.length,
        imageCount: handouts.filter((h) => h.type === 'image').length,
        insetCount: handouts.filter((h) => h.type === 'inset').length,
        storyCount: handouts.filter((h) => h.type === 'story').length
    };

    return { catalogEntry, handouts };
}

/**
 * Extract a gendata-maps.json compatible entry from a raw 5eTools adventure JSON.
 * @param {object} rawJson
 * @param {string} sourceCode
 * @param {object} [meta]
 * @returns {object|null}
 */
export function extractMapCatalogFromAdventure(rawJson, sourceCode, meta = {}) {
    const resolvedMeta = getAdventureMeta(rawJson, sourceCode, meta);
    const chaptersRaw = getAdventureChapters(rawJson);
    if (!chaptersRaw.length) return null;

    const chaptersOut = [];

    chaptersRaw.forEach((chapter, idx) => {
        if (!chapter || typeof chapter !== 'object') return;
        const chapterName = cleanTagsPlain(chapter.name || `Chapter ${idx + 1}`);
        const images = [];

        const seenPaths = new Set();

        function walkMaps(node) {
            if (!node) return;
            if (Array.isArray(node)) {
                for (const item of node) walkMaps(item);
                return;
            }
            if (typeof node !== 'object') return;

            if (node.type === 'image' && node.href && (node.imageType === 'map' || node.imageType === 'mapPlayer')) {
                const hrefPath = node.href.path || node.href.url || '';
                if (hrefPath && !seenPaths.has(hrefPath)) {
                    seenPaths.add(hrefPath);
                    images.push({
                        type: 'image',
                        imageType: node.imageType,
                        title: cleanTagsPlain(node.title || node.caption || 'Untitled Map'),
                        href: {
                            type: node.href.type || 'internal',
                            path: hrefPath
                        },
                        ...(node.id ? { id: node.id } : {}),
                        ...(node.mapParent ? { mapParent: node.mapParent } : {}),
                        ...(node.mapRegions ? { mapRegions: node.mapRegions } : {}),
                        ...(node.grid ? { grid: node.grid } : {})
                    });
                }
            }

            for (const [k, v] of Object.entries(node)) {
                if (k === 'href' || k === 'mapParent' || k === 'mapRegions' || k === 'grid') continue;
                if (v && typeof v === 'object') walkMaps(v);
            }
        }

        walkMaps(chapter);
        if (images.length > 0) {
            chaptersOut.push({
                name: chapterName,
                images
            });
        }
    });

    if (!chaptersOut.length) return null;

    return {
        id: resolvedMeta.id,
        name: resolvedMeta.name,
        source: resolvedMeta.id,
        ...(meta.imageBaseUrl ? { imageBaseUrl: meta.imageBaseUrl } : {}),
        ...(meta.stripImgPrefix ? { stripImgPrefix: true } : {}),
        chapters: chaptersOut
    };
}

/**
 * Normalize an adventure JSON into `{ data: chapters }` shape expected by /data/adventure/adventure-<src>.json.
 * @param {object} rawJson
 * @returns {object}
 */
export function normalizeAdventureDataPayload(rawJson) {
    if (!rawJson || typeof rawJson !== 'object') return { data: [] };
    if (Array.isArray(rawJson.data)) return rawJson;
    return {
        ...rawJson,
        data: getAdventureChapters(rawJson)
    };
}
