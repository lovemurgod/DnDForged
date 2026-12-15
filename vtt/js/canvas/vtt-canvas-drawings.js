// DnDForged Canvas Drawings & Annotations Subsystem
// Handles freehand brush, shapes, text, eraser (destination-out), bounding boxes, resize handles, and flood-fill

export function isDrawingControlledByPlayer(drawing, userRole, username) {
    if (!drawing) return false;
    if (userRole === 'GM') return true;
    if (drawing.ownerUsername && drawing.ownerUsername === username) return true;
    return false;
}

export function getDrawingBoundingBox(d, ctxInteraction = null) {
    if (!d) return null;
    let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
    if (d.type === 'pencil' || d.type === 'brush' || d.type === 'eraser' || d.type === 'polygon') {
        const pts = Array.isArray(d.points) ? d.points : [];
        if (pts.length === 0) return null;
        pts.forEach((p) => {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
        });
        const pad = Math.max(4, (d.strokeWidth || 4) / 2);
        return {
            minX: minX - pad,
            minY: minY - pad,
            maxX: maxX + pad,
            maxY: maxY + pad,
            w: Math.max(1, maxX - minX + pad * 2),
            h: Math.max(1, maxY - minY + pad * 2)
        };
    } else if (d.type === 'line' || d.type === 'arrow' || d.type === 'rect' || d.type === 'circle') {
        const p1 = d.startPoint || { x: 0, y: 0 };
        const p2 = d.endPoint || { x: 0, y: 0 };
        minX = Math.min(p1.x, p2.x);
        maxX = Math.max(p1.x, p2.x);
        minY = Math.min(p1.y, p2.y);
        maxY = Math.max(p1.y, p2.y);
        const pad = Math.max(4, (d.strokeWidth || 4) / 2);
        return {
            minX: minX - pad,
            minY: minY - pad,
            maxX: maxX + pad,
            maxY: maxY + pad,
            w: Math.max(1, maxX - minX + pad * 2),
            h: Math.max(1, maxY - minY + pad * 2)
        };
    } else if (d.type === 'fill') {
        return {
            minX: d.x,
            minY: d.y,
            maxX: d.x + (d.width || 0),
            maxY: d.y + (d.height || 0),
            w: Math.max(1, d.width || 0),
            h: Math.max(1, d.height || 0)
        };
    } else if (d.type === 'text') {
        const fs = d.fontSize || 16;
        const fontFamily = d.fontFamily || 'Open Sans, sans-serif';
        const textVal = d.text || '';
        const textCacheKey = `${textVal}\0${fs}\0${fontFamily}\0${ctxInteraction ? 1 : 0}`;
        let maxLineW;
        let totalH;
        if (d._cachedTextMetrics && d._cachedTextMetrics.key === textCacheKey) {
            maxLineW = d._cachedTextMetrics.maxLineW;
            totalH = d._cachedTextMetrics.totalH;
        } else {
            const lines = textVal.split('\n');
            maxLineW = 30;
            if (ctxInteraction) {
                ctxInteraction.save();
                ctxInteraction.font = `${fs}px ${fontFamily}`;
                lines.forEach((l) => {
                    const w = ctxInteraction.measureText(l).width;
                    if (w > maxLineW) maxLineW = w;
                });
                ctxInteraction.restore();
            } else {
                maxLineW = Math.max(...lines.map((l) => l.length * fs * 0.6), 30);
            }
            totalH = lines.length * (fs * 1.25);
            d._cachedTextMetrics = { key: textCacheKey, maxLineW, totalH };
        }
        return { minX: d.x, minY: d.y - fs, maxX: d.x + maxLineW, maxY: d.y - fs + totalH, w: maxLineW, h: totalH };
    }
    return null;
}

export function getDrawingResizeHandles(d, ctxInteraction = null) {
    const bbox = getDrawingBoundingBox(d, ctxInteraction);
    if (!bbox || bbox.w <= 0 || bbox.h <= 0) return {};
    const { minX, minY, maxX, maxY, w, h } = bbox;
    const midX = minX + w / 2;
    const midY = minY + h / 2;
    return {
        nw: { x: minX, y: minY },
        n: { x: midX, y: minY },
        ne: { x: maxX, y: minY },
        e: { x: maxX, y: midY },
        se: { x: maxX, y: maxY },
        s: { x: midX, y: maxY },
        sw: { x: minX, y: maxY },
        w: { x: minX, y: midY }
    };
}

export function getDrawingResizeHandleAtPoint(d, pt, zoom = 1.0, ctxInteraction = null) {
    if (!d) return null;
    const handles = getDrawingResizeHandles(d, ctxInteraction);
    const threshold = 9 / Math.max(0.01, zoom);
    for (const [key, pos] of Object.entries(handles)) {
        if (Math.hypot(pt.x - pos.x, pt.y - pos.y) <= threshold) {
            return key;
        }
    }
    return null;
}

export function applyDrawingResize(d, origBbox, handle, mouse, origState) {
    if (!origBbox || !origState) return;
    let minX = origBbox.minX;
    let minY = origBbox.minY;
    let maxX = origBbox.maxX;
    let maxY = origBbox.maxY;

    if (handle.includes('w')) minX = Math.min(mouse.x, origBbox.maxX - 10);
    if (handle.includes('e')) maxX = Math.max(mouse.x, origBbox.minX + 10);
    if (handle.includes('n')) minY = Math.min(mouse.y, origBbox.maxY - 10);
    if (handle.includes('s')) maxY = Math.max(mouse.y, origBbox.minY + 10);

    const newW = Math.max(10, maxX - minX);
    const newH = Math.max(10, maxY - minY);
    const scaleX = newW / Math.max(1, origBbox.w);
    const scaleY = newH / Math.max(1, origBbox.h);

    if (origState.type === 'pencil' || origState.type === 'brush' || origState.type === 'polygon') {
        if (origState.points) {
            d.points = origState.points.map((p) => ({
                x: minX + (p.x - origBbox.minX) * scaleX,
                y: minY + (p.y - origBbox.minY) * scaleY
            }));
        }
    } else if (
        origState.type === 'line' ||
        origState.type === 'arrow' ||
        origState.type === 'rect' ||
        origState.type === 'circle'
    ) {
        if (origState.startPoint && origState.endPoint) {
            d.startPoint = {
                x: minX + (origState.startPoint.x - origBbox.minX) * scaleX,
                y: minY + (origState.startPoint.y - origBbox.minY) * scaleY
            };
            d.endPoint = {
                x: minX + (origState.endPoint.x - origBbox.minX) * scaleX,
                y: minY + (origState.endPoint.y - origBbox.minY) * scaleY
            };
        }
    } else if (origState.type === 'fill') {
        d.x = minX;
        d.y = minY;
        d.width = newW;
        d.height = newH;
    } else if (origState.type === 'text') {
        d.x = minX;
        d.y = minY + (origState.fontSize || 16);
        d.fontSize = Math.max(10, Math.round((origState.fontSize || 16) * scaleY));
    }
}

let _cachedDrawingsRef = null;
let _cachedDrawingsCount = -1;
let _cachedSortedDrawings = [];

export function getDrawingAtPoint(pt, drawings, activeLayer, userRole, matchLayer = true, ctxInteraction = null) {
    if (!drawings || typeof drawings !== 'object') return null;
    const keys = Object.keys(drawings);
    if (_cachedDrawingsRef !== drawings || _cachedDrawingsCount !== keys.length) {
        _cachedDrawingsRef = drawings;
        _cachedDrawingsCount = keys.length;
        _cachedSortedDrawings = Object.values(drawings).sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0));
    }
    for (const d of _cachedSortedDrawings) {
        const drawingLayer = d.layer || 'token';
        if (matchLayer && drawingLayer !== activeLayer && userRole !== 'GM') continue;
        if (matchLayer && userRole === 'GM' && drawingLayer !== activeLayer) continue;

        const bbox = getDrawingBoundingBox(d, ctxInteraction);
        if (!bbox) continue;

        if (pt.x >= bbox.minX - 6 && pt.x <= bbox.maxX + 6 && pt.y >= bbox.minY - 6 && pt.y <= bbox.maxY + 6) {
            return d;
        }
    }
    return null;
}

export function drawDrawingObject(
    ctx,
    d,
    isSelected = false,
    activeTool = 'select',
    zoom = 1.0,
    drawingImageCache = null,
    renderAllFn = null,
    ctxInteraction = null
) {
    if (!d) return;
    ctx.save();
    ctx.globalAlpha = d.opacity !== undefined ? d.opacity : 1.0;

    if (isSelected) {
        ctx.shadowColor = '#d4af37';
        ctx.shadowBlur = 8;
    }

    const strokeCol = d.strokeColor || '#eab308';
    const fillCol = d.fillColor || strokeCol;
    const strokeW = d.strokeWidth || 4;
    const isFilled = d.fillMode === 'fill' || d.fillMode === 'both';
    const hasStroke = !d.fillMode || d.fillMode === 'stroke' || d.fillMode === 'both';

    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = fillCol;
    ctx.lineWidth = strokeW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (d.type === 'eraser') {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = '#000000';
        ctx.fillStyle = '#000000';
        ctx.lineWidth = d.strokeWidth || 24;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const pts = d.points || [];
        if (pts.length > 1) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();
        } else if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, (d.strokeWidth || 24) / 2, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        ctx.restore();
        return;
    }

    if (d.type === 'pencil' || d.type === 'brush') {
        const pts = d.points || [];
        if (pts.length > 1) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();
        } else if (pts.length === 1) {
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, strokeW / 2, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (d.type === 'line') {
        const p1 = d.startPoint || { x: 0, y: 0 };
        const p2 = d.endPoint || { x: 0, y: 0 };
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    } else if (d.type === 'arrow') {
        const p1 = d.startPoint || { x: 0, y: 0 };
        const p2 = d.endPoint || { x: 0, y: 0 };
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const headLen = Math.max(12, strokeW * 3);

        const shaftEndDist = Math.max(0, dist - headLen * 0.75);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x + Math.cos(angle) * shaftEndDist, p1.y + Math.sin(angle) * shaftEndDist);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(p2.x - headLen * Math.cos(angle - Math.PI / 6), p2.y - headLen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(p2.x - headLen * Math.cos(angle + Math.PI / 6), p2.y - headLen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fillStyle = strokeCol;
        ctx.fill();
        ctx.stroke();
    } else if (d.type === 'rect') {
        const p1 = d.startPoint || { x: 0, y: 0 };
        const p2 = d.endPoint || { x: 0, y: 0 };
        const rx = Math.min(p1.x, p2.x);
        const ry = Math.min(p1.y, p2.y);
        const rw = Math.abs(p2.x - p1.x);
        const rh = Math.abs(p2.y - p1.y);
        if (isFilled) ctx.fillRect(rx, ry, rw, rh);
        if (hasStroke) ctx.strokeRect(rx, ry, rw, rh);
    } else if (d.type === 'circle') {
        const p1 = d.startPoint || { x: 0, y: 0 };
        const p2 = d.endPoint || { x: 0, y: 0 };
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        const rx = Math.abs(p2.x - p1.x) / 2;
        const ry = Math.abs(p2.y - p1.y) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        if (isFilled) ctx.fill();
        if (hasStroke) ctx.stroke();
    } else if (d.type === 'polygon') {
        const pts = d.points || [];
        if (pts.length > 1) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) {
                ctx.lineTo(pts[i].x, pts[i].y);
            }
            if (d.isClosed !== false) ctx.closePath();
            if (isFilled && d.isClosed !== false) ctx.fill();
            if (hasStroke) ctx.stroke();
        }
    } else if (d.type === 'fill') {
        const src = d.imageData || d.dataUrl;
        if (src) {
            let img = drawingImageCache?.get(src);
            if (!img && drawingImageCache) {
                img = new Image();
                img.src = src;
                if (typeof renderAllFn === 'function') {
                    img.onload = () => renderAllFn();
                }
                drawingImageCache.set(src, img);
            }
            if (img && img.complete) {
                ctx.drawImage(img, d.x, d.y, d.width, d.height);
            }
        }
    } else if (d.type === 'text') {
        const fs = d.fontSize || 16;
        ctx.font = `${fs}px ${d.fontFamily || 'Open Sans, sans-serif'}`;
        ctx.fillStyle = strokeCol;
        const lines = (d.text || '').split('\n');
        lines.forEach((l, idx) => {
            ctx.fillText(l, d.x, d.y + idx * (fs * 1.25));
        });
    }

    ctx.restore();

    if (isSelected && activeTool === 'select') {
        drawDrawingSelectionHandles(ctx, d, zoom, ctxInteraction);
    }
}

export function drawDrawingSelectionHandles(ctx, d, zoom = 1.0, ctxInteraction = null) {
    const bbox = getDrawingBoundingBox(d, ctxInteraction);
    if (!bbox) return;

    ctx.save();
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 1.5 / Math.max(0.01, zoom);
    ctx.setLineDash([4 / Math.max(0.01, zoom), 3 / Math.max(0.01, zoom)]);
    ctx.strokeRect(bbox.minX, bbox.minY, bbox.w, bbox.h);
    ctx.setLineDash([]);

    const handles = getDrawingResizeHandles(d, ctxInteraction);
    const handleRadius = 4.5 / Math.max(0.01, zoom);

    for (const [key, pos] of Object.entries(handles)) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, handleRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#d4af37';
        ctx.lineWidth = 1.5 / Math.max(0.01, zoom);
        ctx.stroke();
    }
    ctx.restore();
}

export function renderDrawingsPass(
    targetLayer,
    ctxInteraction,
    drawings,
    activeLayer,
    userRole,
    selectedDrawingId,
    selectedDrawingIds,
    currentPaintStroke,
    offDrawingCanvas,
    offDrawingCtx,
    isRectInViewportFn,
    drawingImageCache,
    renderAllFn,
    zoom = 1.0,
    activeTool = 'select',
    fogCanvas = null,
    mapWidthArg = null,
    mapHeightArg = null
) {
    const isGmViewing = userRole === 'GM';
    const layerDrawings = Object.values(drawings)
        .filter((d) => (d.layer || 'token') === targetLayer)
        .sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));

    const hasActiveEraserStroke = Boolean(
        currentPaintStroke &&
        currentPaintStroke.type === 'eraser' &&
        (currentPaintStroke.layer || 'token') === targetLayer
    );

    if (layerDrawings.length === 0 && !hasActiveEraserStroke) {
        return;
    }

    const hasEraser = hasActiveEraserStroke || layerDrawings.some((d) => d.type === 'eraser');

    const shouldMaskByFog = Boolean(
        fogCanvas &&
        offDrawingCanvas &&
        offDrawingCtx &&
        typeof offDrawingCtx.drawImage === 'function' &&
        typeof ctxInteraction?.drawImage === 'function' &&
        ctxInteraction?.canvas
    );

    if (!hasEraser && !shouldMaskByFog) {
        layerDrawings.forEach((d) => {
            const drawingLayer = d.layer || 'token';
            if (drawingLayer !== activeLayer && !isGmViewing) return;
            const isControlled = isDrawingControlledByPlayer(d, userRole);
            const isSelected = isControlled && (selectedDrawingId === d.id || selectedDrawingIds?.has(d.id));

            const bbox = getDrawingBoundingBox(d, ctxInteraction);
            if (
                bbox &&
                !isSelected &&
                typeof isRectInViewportFn === 'function' &&
                !isRectInViewportFn(bbox.minX, bbox.minY, bbox.w, bbox.h, 200)
            ) {
                return;
            }

            ctxInteraction.save();
            if (userRole === 'GM' && activeLayer !== drawingLayer) {
                ctxInteraction.globalAlpha = 0.45;
            }
            drawDrawingObject(
                ctxInteraction,
                d,
                isSelected,
                activeTool,
                zoom,
                drawingImageCache,
                renderAllFn,
                ctxInteraction
            );
            ctxInteraction.restore();
        });
        return;
    }

    const bufW = ctxInteraction?.canvas?.width || offDrawingCanvas.width || 2000;
    const bufH = ctxInteraction?.canvas?.height || offDrawingCanvas.height || 1500;
    const mapW = mapWidthArg || bufW;
    const mapH = mapHeightArg || bufH;
    if (offDrawingCanvas.width !== bufW || offDrawingCanvas.height !== bufH) {
        offDrawingCanvas.width = bufW;
        offDrawingCanvas.height = bufH;
    }
    offDrawingCtx.save();
    if (typeof offDrawingCtx.setTransform === 'function') {
        offDrawingCtx.setTransform(1, 0, 0, 1, 0, 0);
    }
    offDrawingCtx.clearRect(0, 0, bufW, bufH);
    offDrawingCtx.restore();
    if (
        ctxInteraction &&
        typeof ctxInteraction.getTransform === 'function' &&
        typeof offDrawingCtx.setTransform === 'function'
    ) {
        offDrawingCtx.setTransform(ctxInteraction.getTransform());
    }

    let renderedAny = false;
    layerDrawings.forEach((d) => {
        const drawingLayer = d.layer || 'token';
        if (drawingLayer !== activeLayer && !isGmViewing) return;
        const isControlled = isDrawingControlledByPlayer(d, userRole);
        const isSelected = isControlled && (selectedDrawingId === d.id || selectedDrawingIds?.has(d.id));

        const bbox = getDrawingBoundingBox(d, ctxInteraction);
        if (
            bbox &&
            !isSelected &&
            typeof isRectInViewportFn === 'function' &&
            !isRectInViewportFn(bbox.minX, bbox.minY, bbox.w, bbox.h, 200)
        ) {
            return;
        }

        renderedAny = true;
        offDrawingCtx.save();
        drawDrawingObject(
            offDrawingCtx,
            d,
            isSelected,
            activeTool,
            zoom,
            drawingImageCache,
            renderAllFn,
            ctxInteraction
        );
        offDrawingCtx.restore();
    });

    if (hasActiveEraserStroke) {
        renderedAny = true;
        offDrawingCtx.save();
        drawDrawingObject(
            offDrawingCtx,
            currentPaintStroke,
            false,
            activeTool,
            zoom,
            drawingImageCache,
            renderAllFn,
            ctxInteraction
        );
        offDrawingCtx.restore();
    }

    if (!renderedAny) return;

    if (shouldMaskByFog) {
        offDrawingCtx.save();
        offDrawingCtx.globalCompositeOperation = 'destination-out';
        offDrawingCtx.drawImage(fogCanvas, 0, 0, mapW, mapH);
        offDrawingCtx.restore();
    }

    ctxInteraction.save();
    if (userRole === 'GM' && activeLayer !== targetLayer) {
        ctxInteraction.globalAlpha = 0.45;
    }
    if (typeof ctxInteraction.setTransform === 'function') {
        ctxInteraction.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctxInteraction.drawImage(offDrawingCanvas, 0, 0);
    ctxInteraction.restore();
}

// Named compatibility aliases
export { drawDrawingSelectionHandles as drawDrawingHandles, getDrawingAtPoint as isPointInDrawing };

export function hexToRgb(hex) {
    let c = (hex || '#000000').replace('#', '');
    if (c.length === 3)
        c = c
            .split('')
            .map((x) => x + x)
            .join('');
    const num = parseInt(c, 16);
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255
    };
}

export function performCanvasFloodFill(startX, startY, options = {}) {
    const canvasInteraction = options.canvasInteraction;
    if (!canvasInteraction) return;
    const mapW = options.mapWidth || canvasInteraction.width;
    const mapH = options.mapHeight || canvasInteraction.height;
    if (startX < 0 || startX >= mapW || startY < 0 || startY >= mapH) return;

    if (typeof document === 'undefined') return;
    const offCanvas = document.createElement('canvas');
    offCanvas.width = mapW;
    offCanvas.height = mapH;
    const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

    const drawings = options.drawings || {};
    const activeLayer = options.activeLayer || 'token';
    Object.values(drawings)
        .filter((d) => (d.layer || 'token') === activeLayer)
        .sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0))
        .forEach((d) => {
            drawDrawingObject(offCtx, d, false);
        });

    const imgData = offCtx.getImageData(0, 0, mapW, mapH);
    const data = imgData.data;

    const startIndex = (Math.floor(startY) * mapW + Math.floor(startX)) * 4;
    const targetR = data[startIndex];
    const targetG = data[startIndex + 1];
    const targetB = data[startIndex + 2];
    const targetA = data[startIndex + 3];

    const fillRgb = hexToRgb(options.paintFillColor || '#eab308');
    const fillR = fillRgb.r;
    const fillG = fillRgb.g;
    const fillB = fillRgb.b;
    const fillA = 255;

    if (
        Math.abs(targetR - fillR) < 5 &&
        Math.abs(targetG - fillG) < 5 &&
        Math.abs(targetB - fillB) < 5 &&
        Math.abs(targetA - fillA) < 5
    ) {
        return;
    }

    const colorMatch = (idx) => {
        const dr = data[idx] - targetR;
        const dg = data[idx + 1] - targetG;
        const db = data[idx + 2] - targetB;
        const da = data[idx + 3] - targetA;
        return dr * dr + dg * dg + db * db + da * da <= 900;
    };

    let minX = startX,
        maxX = startX,
        minY = startY,
        maxY = startY;
    const visited = new Uint8Array(mapW * mapH);
    const queue = [Math.floor(startX), Math.floor(startY)];
    visited[Math.floor(startY) * mapW + Math.floor(startX)] = 1;

    let head = 0;
    const maxPixels = 400000;
    let filledCount = 0;

    while (head < queue.length && filledCount < maxPixels) {
        const cx = queue[head++];
        const cy = queue[head++];
        filledCount++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1];

        for (let i = 0; i < 8; i += 2) {
            const nx = neighbors[i];
            const ny = neighbors[i + 1];

            if (nx >= 0 && nx < mapW && ny >= 0 && ny < mapH) {
                const nIdx = ny * mapW + nx;
                if (!visited[nIdx]) {
                    visited[nIdx] = 1;
                    if (colorMatch(nIdx * 4)) {
                        queue.push(nx, ny);
                    }
                }
            }
        }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw <= 0 || bh <= 0) return;

    function simplifyDP(pts, epsilon) {
        if (pts.length <= 2) return pts;
        let dmax = 0;
        let index = 0;
        const end = pts.length - 1;
        const p1 = pts[0];
        const p2 = pts[end];
        const lineLenSq = (p2.x - p1.x) * (p2.x - p1.x) + (p2.y - p1.y) * (p2.y - p1.y);

        for (let i = 1; i < end; i++) {
            let d = 0;
            if (lineLenSq === 0) {
                d = Math.hypot(pts[i].x - p1.x, pts[i].y - p1.y);
            } else {
                const t = Math.max(
                    0,
                    Math.min(1, ((pts[i].x - p1.x) * (p2.x - p1.x) + (pts[i].y - p1.y) * (p2.y - p1.y)) / lineLenSq)
                );
                d = Math.hypot(pts[i].x - (p1.x + t * (p2.x - p1.x)), pts[i].y - (p1.y + t * (p2.y - p1.y)));
            }
            if (d > dmax) {
                index = i;
                dmax = d;
            }
        }
        if (dmax > epsilon) {
            const rec1 = simplifyDP(pts.slice(0, index + 1), epsilon);
            const rec2 = simplifyDP(pts.slice(index), epsilon);
            return rec1.slice(0, rec1.length - 1).concat(rec2);
        }
        return [p1, p2];
    }

    function traceVisitedContour() {
        let firstX = -1,
            firstY = -1;
        for (let py = minY; py <= maxY; py++) {
            const rOffset = py * mapW;
            for (let px = minX; px <= maxX; px++) {
                if (visited[rOffset + px]) {
                    firstX = px;
                    firstY = py;
                    break;
                }
            }
            if (firstX !== -1) break;
        }
        if (firstX === -1) return null;

        const cdx = [0, 1, 1, 1, 0, -1, -1, -1];
        const cdy = [-1, -1, 0, 1, 1, 1, 0, -1];
        const raw = [{ x: firstX, y: firstY }];
        let curX = firstX,
            curY = firstY,
            cDir = 7;
        let cStep = 0;
        const maxCSteps = 20000;

        while (cStep++ < maxCSteps) {
            let foundNext = false;
            const startCheck = (cDir + 5) % 8;
            for (let i = 0; i < 8; i++) {
                const d = (startCheck + i) % 8;
                const nX = curX + cdx[d];
                const nY = curY + cdy[d];
                if (nX >= 0 && nX < mapW && nY >= 0 && nY < mapH && visited[nY * mapW + nX]) {
                    curX = nX;
                    curY = nY;
                    cDir = d;
                    raw.push({ x: curX, y: curY });
                    foundNext = true;
                    break;
                }
            }
            if (!foundNext) break;
            if (curX === firstX && curY === firstY && raw.length > 2) break;
        }

        if (raw.length < 3) return null;
        return simplifyDP(raw, 1.5);
    }

    const newId = 'drawing_' + Date.now() + Math.random().toString(36).substr(2, 5);
    const contourPoints = traceVisitedContour();
    let newDrawing;

    if (contourPoints && contourPoints.length >= 3) {
        newDrawing = {
            id: newId,
            type: 'polygon',
            points: contourPoints,
            color: options.paintFillColor || '#eab308',
            fillColor: options.paintFillColor || '#eab308',
            fillMode: 'fill',
            isClosed: true,
            layer: activeLayer,
            ownerUsername: options.username,
            opacity: options.paintOpacity || 1.0,
            zIndex: Date.now()
        };
    } else {
        const fillCanvas = document.createElement('canvas');
        fillCanvas.width = bw;
        fillCanvas.height = bh;
        const fillCtx = fillCanvas.getContext('2d');
        const fillImgData = fillCtx.createImageData(bw, bh);

        for (let py = minY; py <= maxY; py++) {
            for (let px = minX; px <= maxX; px++) {
                if (visited[py * mapW + px]) {
                    const fillIdx = ((py - minY) * bw + (px - minX)) * 4;
                    fillImgData.data[fillIdx] = fillR;
                    fillImgData.data[fillIdx + 1] = fillG;
                    fillImgData.data[fillIdx + 2] = fillB;
                    fillImgData.data[fillIdx + 3] = fillA;
                }
            }
        }
        fillCtx.putImageData(fillImgData, 0, 0);

        const dataUrl = fillCanvas.toDataURL();
        newDrawing = {
            id: newId,
            type: 'fill',
            x: minX,
            y: minY,
            width: bw,
            height: bh,
            dataUrl,
            layer: activeLayer,
            ownerUsername: options.username,
            opacity: options.paintOpacity || 1.0,
            zIndex: Date.now()
        };
    }

    if (options.onNewDrawing) {
        options.onNewDrawing(newDrawing);
    }
}

export function openDrawingTextInput(x, y, existingDrawing = null, options = {}) {
    if (typeof document === 'undefined') return;
    if (options.activeDrawingTextarea) {
        if (options.commitDrawingTextInput) options.commitDrawingTextInput();
    }

    const canvasInteraction = options.canvasInteraction;
    if (!canvasInteraction) return;

    const screenCoord = options.canvasToScreen ? options.canvasToScreen(x, y) : { x, y };

    const ta = document.createElement('textarea');
    ta.id = 'vtt-drawing-text-input';
    ta.style.position = 'fixed';
    ta.style.left = `${screenCoord.x}px`;
    ta.style.top = `${screenCoord.y}px`;
    ta.style.zIndex = '9999';
    ta.style.background = 'rgba(15, 23, 42, 0.9)';
    ta.style.color = existingDrawing ? existingDrawing.color || '#ffffff' : options.paintStrokeColor || '#ffffff';
    ta.style.border = '1px solid var(--color-gold-base)';
    ta.style.borderRadius = '4px';
    ta.style.padding = '4px 8px';
    ta.style.outline = 'none';
    ta.style.resize = 'both';
    ta.style.overflow = 'hidden';
    ta.style.fontFamily = 'var(--font-primary, "Open Sans", sans-serif)';
    ta.style.fontSize = `${(existingDrawing?.fontSize || options.paintStrokeWidth * 4 || 20) * (options.zoom || 1)}px`;
    ta.value = existingDrawing ? existingDrawing.text || '' : '';

    document.body.appendChild(ta);
    setTimeout(() => ta.focus(), 20);

    if (options.setActiveDrawingTextState) {
        options.setActiveDrawingTextState({
            textarea: ta,
            x,
            y,
            existingDrawing
        });
    }

    ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (options.commitDrawingTextInput) options.commitDrawingTextInput();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            if (options.cancelDrawingTextInput) options.cancelDrawingTextInput();
        }
    });
}

export function commitDrawingTextInput(state, options = {}) {
    if (!state || !state.textarea) return;
    const text = state.textarea.value.trim();
    const existing = state.existingDrawing;
    state.textarea.remove();

    if (text) {
        if (existing) {
            if (options.paintUndoStack) {
                options.paintUndoStack.push({ action: 'edit', drawing: { ...existing } });
            }
            existing.text = text;
            if (options.onUpdateDrawing) options.onUpdateDrawing(existing);
        } else {
            const newId = 'drawing_' + Date.now() + Math.random().toString(36).substr(2, 5);
            const newDrawing = {
                id: newId,
                type: 'text',
                x: state.x,
                y: state.y,
                text,
                color: options.paintStrokeColor || '#ffffff',
                fontSize: options.paintStrokeWidth ? Math.max(12, options.paintStrokeWidth * 4) : 20,
                layer: options.activeLayer || 'token',
                ownerUsername: options.username,
                zIndex: Date.now()
            };
            if (options.onNewDrawing) options.onNewDrawing(newDrawing);
        }
    }
}

export function cancelDrawingTextInput(state = {}) {
    if (state && state.textarea) {
        state.textarea.remove();
    }
}

export function eraseDrawingsAtPoint(pt, drawings, options = {}) {
    if (!drawings || !pt) return;
    const targetLayer = options.activeLayer || 'token';
    const radius = (options.paintEraserSize || 20) / (options.zoom || 1);
    let changed = false;

    Object.entries(drawings).forEach(([id, d]) => {
        if ((d.layer || 'token') !== targetLayer) return;
        if (options.isDrawingControlledByPlayer && !options.isDrawingControlledByPlayer(d)) return;
        const bbox = getDrawingBoundingBox(d, options.ctx);
        if (!bbox) return;

        // Bounding box pre-check
        if (
            pt.x < bbox.minX - radius ||
            pt.x > bbox.maxX + radius ||
            pt.y < bbox.minY - radius ||
            pt.y > bbox.maxY + radius
        ) {
            return;
        }

        // Precise stroke hit-check: avoid deleting drawings when clicking in empty bounding box space
        let hit = false;
        if (d.type === 'pencil' || d.type === 'brush' || d.type === 'eraser') {
            const pts = d.points || [];
            const thresh = radius + (d.strokeWidth || 4) / 2;
            for (let i = 0; i < pts.length; i++) {
                if (Math.hypot(pt.x - pts[i].x, pt.y - pts[i].y) <= thresh) {
                    hit = true;
                    break;
                }
            }
        } else if (d.type === 'line' || d.type === 'arrow') {
            const p1 = d.startPoint || { x: d.x || 0, y: d.y || 0 };
            const p2 = d.endPoint || { x: (d.x || 0) + (d.width || 0), y: (d.y || 0) + (d.height || 0) };
            const l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y) ** 2;
            const t =
                l2 === 0
                    ? 0
                    : Math.max(0, Math.min(1, ((pt.x - p1.x) * (p2.x - p1.x) + (pt.y - p1.y) * (p2.y - p1.y)) / l2));
            const dist = Math.hypot(pt.x - (p1.x + t * (p2.x - p1.x)), pt.y - (p1.y + t * (p2.y - p1.y)));
            if (dist <= radius + (d.strokeWidth || 4) / 2) hit = true;
        } else if (d.type === 'polygon') {
            const pts = d.points || [];
            const thresh = radius + (d.strokeWidth || 4) / 2;
            for (let i = 0; i < pts.length; i++) {
                const p1 = pts[i];
                const p2 = pts[(i + 1) % pts.length];
                const l2 = Math.hypot(p2.x - p1.x, p2.y - p1.y) ** 2;
                const t =
                    l2 === 0
                        ? 0
                        : Math.max(
                              0,
                              Math.min(1, ((pt.x - p1.x) * (p2.x - p1.x) + (pt.y - p1.y) * (p2.y - p1.y)) / l2)
                          );
                const dist = Math.hypot(pt.x - (p1.x + t * (p2.x - p1.x)), pt.y - (p1.y + t * (p2.y - p1.y)));
                if (dist <= thresh) {
                    hit = true;
                    break;
                }
            }
        } else {
            hit = true; // Fallback for text or fills inside bounding box
        }

        if (hit) {
            if (options.paintUndoStack) {
                options.paintUndoStack.push({ action: 'delete', drawing: { ...d } });
            }
            delete drawings[id];
            changed = true;
        }
    });

    if (changed && options.onDrawingsChanged) {
        options.onDrawingsChanged();
    }
}

export function paintUndo(options = {}) {
    const paintUndoStack = options.paintUndoStack || [];
    const paintRedoStack = options.paintRedoStack || [];
    const drawings = options.drawings || {};

    if (paintUndoStack.length === 0) return;
    const op = paintUndoStack.pop();

    if (op.action === 'add') {
        const id = op.drawing.id;
        if (drawings[id]) {
            paintRedoStack.push({ action: 'add', drawing: { ...drawings[id] } });
            delete drawings[id];
        }
    } else if (op.action === 'delete') {
        drawings[op.drawing.id] = { ...op.drawing };
        paintRedoStack.push({ action: 'delete', drawing: { ...op.drawing } });
    } else if (op.action === 'edit') {
        const current = drawings[op.drawing.id];
        if (current) {
            paintRedoStack.push({ action: 'edit', drawing: { ...current } });
            drawings[op.drawing.id] = { ...op.drawing };
        }
    }

    if (options.onDrawingsChanged) options.onDrawingsChanged();
}

export function paintRedo(options = {}) {
    const paintUndoStack = options.paintUndoStack || [];
    const paintRedoStack = options.paintRedoStack || [];
    const drawings = options.drawings || {};

    if (paintRedoStack.length === 0) return;
    const op = paintRedoStack.pop();

    if (op.action === 'add') {
        drawings[op.drawing.id] = { ...op.drawing };
        paintUndoStack.push({ action: 'add', drawing: { ...op.drawing } });
    } else if (op.action === 'delete') {
        if (drawings[op.drawing.id]) {
            paintUndoStack.push({ action: 'delete', drawing: { ...drawings[op.drawing.id] } });
            delete drawings[op.drawing.id];
        }
    } else if (op.action === 'edit') {
        const current = drawings[op.drawing.id];
        if (current) {
            paintUndoStack.push({ action: 'edit', drawing: { ...current } });
            drawings[op.drawing.id] = { ...op.drawing };
        }
    }

    if (options.onDrawingsChanged) options.onDrawingsChanged();
}

export function showDrawingContextMenu(drawingId, clientX, clientY, context = {}) {
    if (typeof document === 'undefined') return;
    const oldMenu = document.getElementById('vtt-token-context-menu');
    if (oldMenu) oldMenu.remove();

    const drawings = context.drawings || {};
    const d = drawings[drawingId];
    if (!d) return;

    const menu = document.createElement('div');
    menu.id = 'vtt-token-context-menu';
    menu.className = 'vtt-token-context-menu';
    menu.style.left = `${clientX}px`;
    menu.style.top = `${clientY}px`;

    menu.innerHTML = `
        <div class="vtt-token-menu-header"><i class="fa-solid fa-paintbrush"></i> Drawing Object</div>
        <div class="vtt-token-menu-item" id="menu-draw-front"><span><i class="fa-solid fa-angles-up item-icon"></i> Bring to Front</span></div>
        <div class="vtt-token-menu-item" id="menu-draw-forward"><span><i class="fa-solid fa-angle-up item-icon"></i> Bring Forward</span></div>
        <div class="vtt-token-menu-item" id="menu-draw-backward"><span><i class="fa-solid fa-angle-down item-icon"></i> Send Backward</span></div>
        <div class="vtt-token-menu-item" id="menu-draw-back"><span><i class="fa-solid fa-angles-down item-icon"></i> Send to Back</span></div>
        <div class="vtt-token-menu-divider"></div>
        <div class="vtt-token-menu-item text-danger" id="menu-draw-delete" style="color:var(--color-danger);"><span><i class="fa-solid fa-trash item-icon"></i> Delete</span></div>
    `;

    document.body.appendChild(menu);

    const menuRect = menu.getBoundingClientRect();
    if (clientX + menuRect.width > window.innerWidth) menu.style.left = `${window.innerWidth - menuRect.width - 10}px`;
    if (clientY + menuRect.height > window.innerHeight)
        menu.style.top = `${window.innerHeight - menuRect.height - 10}px`;

    const closeMenu = (e) => {
        if (!e || !menu.contains(e.target)) {
            menu.remove();
            window.removeEventListener('click', closeMenu);
            window.removeEventListener('contextmenu', closeMenu);
        }
    };

    menu.querySelector('#menu-draw-front')?.addEventListener('click', () => {
        const allZ = Object.values(drawings).map((x) => x.zIndex || 0);
        d.zIndex = Math.max(...allZ, 0) + 1;
        closeMenu();
        context.onDrawingsChanged?.();
    });

    menu.querySelector('#menu-draw-forward')?.addEventListener('click', () => {
        const sameLayer = Object.values(drawings)
            .filter((x) => (x.layer || 'token') === (d.layer || 'token'))
            .map((x) => x.zIndex || 0)
            .sort((a, b) => a - b);
        const curZ = d.zIndex || 0;
        const nextZ = sameLayer.find((z) => z > curZ);
        d.zIndex = nextZ !== undefined ? nextZ + 1 : curZ + 1;
        closeMenu();
        context.onDrawingsChanged?.();
    });

    menu.querySelector('#menu-draw-backward')?.addEventListener('click', () => {
        const sameLayer = Object.values(drawings)
            .filter((x) => (x.layer || 'token') === (d.layer || 'token'))
            .map((x) => x.zIndex || 0)
            .sort((a, b) => b - a);
        const curZ = d.zIndex || 0;
        const prevZ = sameLayer.find((z) => z < curZ);
        d.zIndex = prevZ !== undefined ? prevZ - 1 : curZ - 1;
        closeMenu();
        context.onDrawingsChanged?.();
    });

    menu.querySelector('#menu-draw-back')?.addEventListener('click', () => {
        const allZ = Object.values(drawings).map((x) => x.zIndex || 0);
        d.zIndex = Math.min(...allZ, 0) - 1;
        closeMenu();
        context.onDrawingsChanged?.();
    });

    menu.querySelector('#menu-draw-delete')?.addEventListener('click', () => {
        if (context.paintUndoStack) context.paintUndoStack.push({ action: 'delete', drawing: { ...d } });
        delete drawings[drawingId];
        closeMenu();
        context.onDrawingsChanged?.();
    });

    setTimeout(() => {
        window.addEventListener('click', closeMenu);
        window.addEventListener('contextmenu', closeMenu);
    }, 10);
}

export function setupPaintRibbonControls(state, callbacks = {}) {
    if (typeof document === 'undefined') return;
    const ribbon = document.getElementById('panel-paint-ribbon');
    if (!ribbon) return;
    if (ribbon.dataset.paintRibbonInitialized === 'true') return;
    ribbon.dataset.paintRibbonInitialized = 'true';

    ribbon.querySelectorAll('.paint-subtool-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            ribbon.querySelectorAll('.paint-subtool-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            if (state) state.paintSubTool = btn.dataset.subtool;
            if (callbacks.onSubToolChange) callbacks.onSubToolChange(btn.dataset.subtool);
        });
    });

    ribbon.querySelectorAll('.paint-size-dot').forEach((btn) => {
        btn.addEventListener('click', () => {
            ribbon.querySelectorAll('.paint-size-dot').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const size = parseInt(btn.dataset.size) || 4;
            if (state) state.paintStrokeWidth = size;
            const lbl = document.getElementById('paint-size-label');
            if (lbl) lbl.textContent = `${size}px`;
            if (callbacks.onSizeChange) callbacks.onSizeChange(size);
        });
    });

    ribbon.querySelectorAll('.paint-opt-btn[data-fillmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            ribbon.querySelectorAll('.paint-opt-btn[data-fillmode]').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            if (state) state.paintFillMode = btn.dataset.fillmode;
        });
    });

    const gridSnapBtn = document.getElementById('btn-paint-gridsnap');
    if (gridSnapBtn) {
        gridSnapBtn.addEventListener('click', () => {
            gridSnapBtn.classList.toggle('active');
            if (state) state.paintGridSnap = gridSnapBtn.classList.contains('active');
        });
    }

    const swatches = ribbon.querySelectorAll('.paint-swatch');
    const customColor = document.getElementById('paint-custom-color');
    const indicator = document.getElementById('paint-active-indicator');

    swatches.forEach((sw) => {
        sw.addEventListener('click', () => {
            swatches.forEach((s) => s.classList.remove('active'));
            sw.classList.add('active');
            const color = sw.dataset.color;
            if (state) {
                state.paintStrokeColor = color;
                state.paintFillColor = color;
            }
            if (customColor) customColor.value = color;
            if (indicator) indicator.style.background = color;
            if (callbacks.onColorChange) callbacks.onColorChange(color);
        });
    });

    if (customColor) {
        customColor.addEventListener('input', (e) => {
            const color = e.target.value;
            swatches.forEach((s) => s.classList.remove('active'));
            if (state) {
                state.paintStrokeColor = color;
                state.paintFillColor = color;
            }
            if (indicator) indicator.style.background = color;
            if (callbacks.onColorChange) callbacks.onColorChange(color);
        });
    }

    const closeBtn = document.getElementById('btn-paint-ribbon-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            ribbon.classList.add('vtt-hidden');
        });
    }

    const undoBtn = document.getElementById('btn-paint-undo');
    if (undoBtn) {
        undoBtn.addEventListener('click', () => {
            if (callbacks.onUndo) callbacks.onUndo();
        });
    }

    const redoBtn = document.getElementById('btn-paint-redo');
    if (redoBtn) {
        redoBtn.addEventListener('click', () => {
            if (callbacks.onRedo) callbacks.onRedo();
        });
    }
}
