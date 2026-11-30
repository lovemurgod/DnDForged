import { test, expect } from '@playwright/test';
import { joinAsGM } from './helpers/visual-fixture.mjs';

test.describe('Stage 5D Accessibility Verification', () => {
    test('exposes landmarks, accessible names, and live regions on desktop VTT', async ({ page }) => {
        await joinAsGM(page);

        await expect(page.locator('nav#vtt-controls')).toHaveAttribute('aria-label', 'Tabletop tools');
        await expect(page.locator('aside#vtt-sidebar')).toHaveAttribute('aria-label', 'Tabletop sidebar');
        await expect(page.locator('#chat-messages')).toHaveAttribute('aria-live', 'polite');
        await expect(page.locator('#vtt-connection-status-pill')).toHaveAttribute('aria-live', 'polite');
        await expect(page.locator('#vtt-save-status-pill')).toHaveAttribute('aria-live', 'polite');

        // Icon-only toolbar & sidebar buttons have accessible names
        await expect(page.locator('#tool-select')).toHaveAttribute('aria-label', /.+/);
        await expect(page.locator('#btn-chat-send')).toHaveAttribute('aria-label', /.+/);
        await expect(page.locator('#vtt-sidebar .tab-header[data-tab="tab-chat"]')).toHaveAttribute('aria-label', /.+/);
    });

    test('modal provides dialog semantics, focus entry, Tab containment, Escape close, and focus restoration', async ({
        page
    }) => {
        await joinAsGM(page);

        // Open Upload/Change Map modal from left toolbar
        const openBtn = page.locator('#btn-change-map');
        await openBtn.focus();
        await openBtn.click();

        const modal = page.locator('#modal-upload-map');
        await expect(modal).toBeVisible();
        await expect(modal).toHaveAttribute('role', 'dialog');
        await expect(modal).toHaveAttribute('aria-modal', 'true');

        // Focus should enter inside the modal
        const focusInside = await page.evaluate(() => {
            const m = document.getElementById('modal-upload-map');
            return Boolean(m && m.contains(document.activeElement));
        });
        expect(focusInside).toBe(true);

        // Pressing Tab repeatedly keeps focus contained inside #modal-upload-map
        for (let i = 0; i < 6; i += 1) {
            await page.keyboard.press('Tab');
            const stillInside = await page.evaluate(() => {
                const m = document.getElementById('modal-upload-map');
                return Boolean(m && m.contains(document.activeElement));
            });
            expect(stillInside).toBe(true);
        }

        // Escape dismisses modal and restores focus to trigger button
        await page.keyboard.press('Escape');
        await expect(modal).toBeHidden();
        const restoredToTrigger = await page.evaluate(() => {
            return document.activeElement?.id === 'btn-change-map';
        });
        expect(restoredToTrigger).toBe(true);
    });

    test('sidebar tablist supports vertical arrow-key navigation and updates aria-selected', async ({ page }) => {
        await joinAsGM(page);

        const chatTab = page.locator('#vtt-sidebar .tab-header[data-tab="tab-chat"]');
        const charsTab = page.locator('#vtt-sidebar .tab-header[data-tab="tab-characters"]');
        await chatTab.focus();
        await chatTab.click();
        await expect(chatTab).toHaveAttribute('aria-selected', 'true');

        await page.keyboard.press('ArrowDown');
        await expect(charsTab).toBeFocused();
        await expect(charsTab).toHaveAttribute('aria-selected', 'true');
        await expect(chatTab).toHaveAttribute('aria-selected', 'false');
    });

    test('settings filter modal traps focus and restores focus on Escape', async ({ page }) => {
        await joinAsGM(page);

        await page.click('#vtt-sidebar .tab-header[data-tab="tab-library"]');
        const filterBtn = page.locator('#btn-bestiary-filter');
        await filterBtn.focus();
        await filterBtn.click();

        const filterModal = page.locator('#modal-bestiary-filter');
        await expect(filterModal).toBeVisible();
        await expect(filterModal).toHaveAttribute('role', 'dialog');
        await expect(filterModal).toHaveAttribute('aria-modal', 'true');

        await page.keyboard.press('Tab');
        const inside = await page.evaluate(() => {
            const m = document.getElementById('modal-bestiary-filter');
            return Boolean(m && m.contains(document.activeElement));
        });
        expect(inside).toBe(true);

        await page.keyboard.press('Escape');
        await expect(filterModal).toBeHidden();
        const restored = await page.evaluate(() => document.activeElement?.id === 'btn-bestiary-filter');
        expect(restored).toBe(true);
    });

    test('respects prefers-reduced-motion media query', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await joinAsGM(page);

        const duration = await page.evaluate(() => {
            const btn = document.getElementById('tool-select');
            return btn ? window.getComputedStyle(btn).transitionDuration : '';
        });
        expect(duration).toMatch(/1e-05s|0\.0*1ms|0s/);
    });
});
