/**
 * vtt-boot.js
 * Master Client Bootstrapper for ForgeDVTT.
 * Orchestrates global security initialization, concurrent module preloading,
 * authentication, resilient socket sessions, and tabletop UI lifecycle.
 */

import { initVttGlobals } from './vtt-globals.js';
import '../vtt-utils.js';
import '../vtt-event-bus.js';
import { setupLoginHandlers } from './vtt-auth.js';
import { preloadVttModules, startSocketConnection, setupAllowlistGlobals } from './vtt-session.js';
import { updateTabletopPauseUI, setupPauseAndXCardControls } from './vtt-pause.js';
import { setupSidebarTabs, setupUniversalModalDismissal } from './vtt-modals.js';

// 1. Initialize global configurations and security sanitizers
initVttGlobals();
setupAllowlistGlobals();

// 1b. Load non-critical icon & Google Font stylesheets asynchronously so first paint isn't blocked
if (typeof document !== 'undefined' && document.head) {
    const deferredCss = [
        'vendor/fontawesome/css/all.min.css',
        'https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700;800&family=Open+Sans:ital,wght@0,300..800;1,300..800&family=Outfit:wght@600;700;900&display=swap'
    ];
    for (const href of deferredCss) {
        if (!document.head.querySelector(`link[rel="stylesheet"][href="${href}"]`)) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            document.head.appendChild(link);
        }
    }
}

// 2. Preload modules concurrently and boot themes engine early
export const moduleInitPromise = preloadVttModules();
moduleInitPromise
    .then((mods) => {
        if (typeof window !== 'undefined' && mods.initVttThemes && !window.VTT?.themesEngine) {
            window.VTT.themesEngine = mods.initVttThemes(window.VTT);
        }
    })
    .catch((err) => console.error('Themes early boot error:', err));

// 3. Initialize UI event handlers and login gateway
setupLoginHandlers({
    onStartSocketConnection: (campaignId, username, role, gmPassword, p2pOptions = {}) => {
        return startSocketConnection(campaignId, username, role, gmPassword, {
            moduleInitPromise,
            updateTabletopPauseUI,
            ...p2pOptions
        });
    }
});

setupSidebarTabs();
setupUniversalModalDismissal();
setupPauseAndXCardControls();
