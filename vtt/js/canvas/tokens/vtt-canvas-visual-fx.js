// DnDForged Canvas Visual Effects & Overlays Module
// Handles DOM overlay effects: active turn glow outline, initiative card hover highlight, and GM off-screen indicator

let cachedOverlayContainer = null;
let cachedGlowNode = null;
let cachedHoverNode = null;
let cachedOffscreenIndicator = null;
const multiActiveGlowPool = [];
const multiHoverGlowPool = [];

export function invalidateVisualFxDomCache() {
    cachedOverlayContainer = null;
    cachedGlowNode = null;
    cachedHoverNode = null;
    cachedOffscreenIndicator = null;
    for (const el of multiActiveGlowPool) {
        try {
            el.remove();
        } catch (_) {}
    }
    multiActiveGlowPool.length = 0;
    for (const el of multiHoverGlowPool) {
        try {
            el.remove();
        } catch (_) {}
    }
    multiHoverGlowPool.length = 0;
}

function getConnectedEl(cached, id) {
    if (cached && cached.isConnected) return cached;
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
}

function applyGlowNodeStyles(node, { left, top, width, height, border, borderRadius, boxShadow, opacity }) {
    const key = `${left}|${top}|${width}|${height}|${border}|${borderRadius}|${boxShadow || ''}|${opacity || ''}`;
    if (node.dataset.fxStyleKey === key && node.style.display === 'block') return;
    node.dataset.fxStyleKey = key;
    node.style.display = 'block';
    node.style.left = left;
    node.style.top = top;
    node.style.width = width;
    node.style.height = height;
    node.style.boxSizing = 'border-box';
    node.style.border = border;
    node.style.borderRadius = borderRadius;
    node.style.boxShadow = boxShadow || 'none';
    node.style.backgroundColor = 'transparent';
    if (opacity !== undefined) node.style.opacity = opacity;
}

export function updateVisualFx(ctx) {
    const {
        vtt,
        tokens,
        activeLayer,
        grid,
        initiativeHoverTokenId,
        panX,
        panY,
        zoom,
        getTokenDrawDimensions,
        getTokenCategory,
        getCategoryColor
    } = ctx;

    if (typeof document === 'undefined') return;
    cachedOverlayContainer = getConnectedEl(cachedOverlayContainer, 'vtt-html-overlays');
    const overlayContainer = cachedOverlayContainer;
    if (!overlayContainer) return;

    // =====================================================================
    // 1. ACTIVE INITIATIVE TOKEN SOLID OUTLINE (5% cell width, no glow/fade)
    // =====================================================================
    cachedGlowNode = getConnectedEl(cachedGlowNode, 'vtt-active-initiative-glow');
    let glowNode = cachedGlowNode;

    let activeTokens = [];
    if (vtt.campaignState && vtt.campaignState.initiative && vtt.campaignState.initiative.combatants) {
        const combatants = vtt.campaignState.initiative.combatants;
        const activeIdx = vtt.campaignState.initiative.activeTurnIndex;
        if (activeIdx >= 0 && activeIdx < combatants.length) {
            const combatant = combatants[activeIdx];
            const activeIds =
                Array.isArray(combatant.tokenIds) && combatant.tokenIds.length > 0
                    ? combatant.tokenIds
                    : combatant.tokenId
                      ? [combatant.tokenId]
                      : [];
            activeTokens = activeIds.map((id) => tokens[id]).filter(Boolean);
        }
    }

    let usedMultiActiveCount = 0;
    if (activeTokens.length > 0) {
        const cellWidth = grid && grid.size ? grid.size : 50;
        const outlineThickness = Math.max(2, Math.round(cellWidth * 0.05));

        let renderedAny = false;
        activeTokens.forEach((actTok) => {
            if (actTok.layer !== activeLayer && vtt.role !== 'GM') return;

            let targetNode;
            if (!renderedAny) {
                if (!glowNode) {
                    glowNode = document.createElement('div');
                    glowNode.id = 'vtt-active-initiative-glow';
                    glowNode.style.position = 'absolute';
                    glowNode.style.pointerEvents = 'none';
                    glowNode.style.zIndex = '10';
                    overlayContainer.appendChild(glowNode);
                    cachedGlowNode = glowNode;
                }
                targetNode = glowNode;
            } else {
                const poolIdx = usedMultiActiveCount++;
                targetNode = multiActiveGlowPool[poolIdx];
                if (!targetNode || !targetNode.isConnected) {
                    targetNode = document.createElement('div');
                    targetNode.className = 'vtt-active-initiative-glow-multi';
                    targetNode.style.position = 'absolute';
                    targetNode.style.pointerEvents = 'none';
                    targetNode.style.zIndex = '10';
                    overlayContainer.appendChild(targetNode);
                    multiActiveGlowPool[poolIdx] = targetNode;
                }
            }
            renderedAny = true;

            const { drawW, drawH } = getTokenDrawDimensions(actTok);
            const category = getTokenCategory(actTok);
            const solidColor = getCategoryColor(category);

            applyGlowNodeStyles(targetNode, {
                left: `${actTok.x - outlineThickness}px`,
                top: `${actTok.y - outlineThickness}px`,
                width: `${drawW + outlineThickness * 2}px`,
                height: `${drawH + outlineThickness * 2}px`,
                border: `${outlineThickness}px solid ${solidColor}`,
                borderRadius: !actTok.isAsset ? '50%' : '0',
                boxShadow: 'none',
                opacity: '1'
            });
        });

        if (!renderedAny && glowNode) {
            glowNode.style.display = 'none';
        }
    } else if (glowNode) {
        glowNode.style.display = 'none';
    }
    for (let i = usedMultiActiveCount; i < multiActiveGlowPool.length; i++) {
        if (multiActiveGlowPool[i] && multiActiveGlowPool[i].style.display !== 'none') {
            multiActiveGlowPool[i].style.display = 'none';
        }
    }

    // =====================================================================
    // 2. INITIATIVE CARD HOVER HIGHLIGHT & OFF-SCREEN INDICATOR
    // =====================================================================
    cachedHoverNode = getConnectedEl(cachedHoverNode, 'vtt-initiative-hover-glow');
    cachedOffscreenIndicator = getConnectedEl(cachedOffscreenIndicator, 'vtt-offscreen-indicator');
    let hoverNode = cachedHoverNode;
    const offscreenIndicator = cachedOffscreenIndicator;

    const hoverIds = Array.isArray(initiativeHoverTokenId)
        ? initiativeHoverTokenId.filter(Boolean)
        : initiativeHoverTokenId
          ? [initiativeHoverTokenId]
          : [];

    const validHoverTokens = hoverIds.map((id) => tokens[id]).filter(Boolean);

    let usedMultiHoverCount = 0;
    if (validHoverTokens.length > 0) {
        if (offscreenIndicator) offscreenIndicator.style.display = 'none';

        const cellWidth = grid && grid.size ? grid.size : 50;
        const hOutline = Math.max(3, Math.round(cellWidth * 0.06));
        const vpW = window.innerWidth;
        const vpH = window.innerHeight;

        let renderedAny = false;
        validHoverTokens.forEach((hToken) => {
            if (hToken.layer !== activeLayer && vtt.role !== 'GM') return;

            const { drawW: hW, drawH: hH } = getTokenDrawDimensions(hToken);
            const screenLeft = panX + hToken.x * zoom;
            const screenTop = panY + hToken.y * zoom;
            const screenRight = screenLeft + hW * zoom;
            const screenBottom = screenTop + hH * zoom;

            const isOffScreen = screenRight < 40 || screenLeft > vpW - 40 || screenBottom < 40 || screenTop > vpH - 40;
            if (isOffScreen) return;

            const hCat = getTokenCategory(hToken);
            const hColor = getCategoryColor(hCat);

            let node;
            if (!renderedAny) {
                if (!hoverNode) {
                    hoverNode = document.createElement('div');
                    hoverNode.id = 'vtt-initiative-hover-glow';
                    hoverNode.style.position = 'absolute';
                    hoverNode.style.pointerEvents = 'none';
                    hoverNode.style.zIndex = '12';
                    overlayContainer.appendChild(hoverNode);
                    cachedHoverNode = hoverNode;
                }
                node = hoverNode;
            } else {
                const poolIdx = usedMultiHoverCount++;
                node = multiHoverGlowPool[poolIdx];
                if (!node || !node.isConnected) {
                    node = document.createElement('div');
                    node.className = 'vtt-initiative-hover-glow-multi';
                    node.style.position = 'absolute';
                    node.style.pointerEvents = 'none';
                    node.style.zIndex = '12';
                    overlayContainer.appendChild(node);
                    multiHoverGlowPool[poolIdx] = node;
                }
            }
            renderedAny = true;

            applyGlowNodeStyles(node, {
                left: `${hToken.x - hOutline}px`,
                top: `${hToken.y - hOutline}px`,
                width: `${hW + hOutline * 2}px`,
                height: `${hH + hOutline * 2}px`,
                border: `${hOutline}px solid ${hColor}`,
                borderRadius: !hToken.isAsset ? '50%' : '0',
                boxShadow: `0 0 16px ${hColor}, inset 0 0 8px ${hColor}`
            });
        });

        if (!renderedAny && hoverNode) {
            hoverNode.style.display = 'none';
        }
    } else {
        if (hoverNode && hoverNode.style.display !== 'none') hoverNode.style.display = 'none';
        if (offscreenIndicator && offscreenIndicator.style.display !== 'none') {
            offscreenIndicator.style.display = 'none';
        }
    }
    for (let i = usedMultiHoverCount; i < multiHoverGlowPool.length; i++) {
        if (multiHoverGlowPool[i] && multiHoverGlowPool[i].style.display !== 'none') {
            multiHoverGlowPool[i].style.display = 'none';
        }
    }
}
