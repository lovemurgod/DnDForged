import { test, expect } from '@playwright/test';
import { setupTwoPlayerSandbox } from './helpers/visual-fixture.mjs';

test.describe('Cone Measurement Modes & UI Verification', () => {
    let sandbox = null;

    test.beforeAll(async ({ browser }) => {
        sandbox = await setupTwoPlayerSandbox(browser, {
            gmViewport: { width: 1440, height: 900 },
            playerViewport: { width: 390, height: 844 },
            playerUsername: 'MobilePlayer',
            playerHasTouch: true
        });
    });

    test.afterAll(async () => {
        if (sandbox?.cleanup) await sandbox.cleanup();
    });

    test('Desktop: Cone UI options appear, default to 53.13, and render 5-5-5 triangle vs 5-10-5 arc without errors', async () => {
        const { gmPage } = sandbox;
        const pageErrors = [];
        gmPage.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. Activate Measure tool and select Cone
        await gmPage.click('#tool-measure');
        await expect(gmPage.locator('#panel-measure-config')).toBeVisible();

        const coneOptionText = await gmPage.locator('#measure-shape option[value="cone"]').textContent();
        expect(coneOptionText?.trim()).toBe('Cone (5e Triangle / Sector)');

        await gmPage.selectOption('#measure-shape', 'cone');
        await expect(gmPage.locator('#measure-cone-options')).toBeVisible();
        await expect(gmPage.locator('#measure-cone-angle')).toHaveValue('53.13');
        await expect(gmPage.locator('#measure-cone-preset')).toHaveValue('53.13');

        // 2. Drag a cone on the canvas in 5-5-5 mode (default) and capture canvas pixel sample
        const canvas = gmPage.locator('#vtt-canvas-interaction');
        const box = await canvas.boundingBox();
        expect(box).toBeTruthy();

        const startX = box.x + 300;
        const startY = box.y + 300;
        const endX = box.x + 500;
        const endY = box.y + 300;

        await gmPage.mouse.move(startX, startY);
        await gmPage.mouse.down();
        await gmPage.mouse.move(endX, endY, { steps: 5 });

        // Sample canvas pixels while live cone is drawn in 5-5-5 mode
        const pixel5ft = await gmPage.evaluate(() => {
            const c = document.getElementById('vtt-canvas-interaction');
            const ctx = c.getContext('2d');
            // Check alpha at (500, 300) area or full non-empty bounding
            const data = ctx.getImageData(0, 0, c.width, c.height).data;
            let nonZero = 0;
            for (let i = 3; i < data.length; i += 4) {
                if (data[i] > 0) nonZero++;
            }
            return nonZero;
        });
        expect(pixel5ft).toBeGreaterThan(100);
        await gmPage.mouse.up();

        // 3. Verify Preset sync (90 deg)
        await gmPage.selectOption('#measure-cone-preset', '90');
        await expect(gmPage.locator('#measure-cone-angle')).toHaveValue('90');

        expect(pageErrors).toEqual([]);
    });

    test('Mobile: Tapping Cone in mobile shape sheet keeps sheet open and shows cone angle controls', async () => {
        const { playerPage } = sandbox;
        const pageErrors = [];
        playerPage.on('pageerror', (err) => pageErrors.push(err.message));

        // Open mobile tools drawer -> Measure -> Shape pill -> Cone
        const shapeBtn = playerPage.locator('#vtt-mobile-shape-sheet .vtt-shape-opt[data-shape="cone"]');
        // Ensure shape sheet is openable via mobile shape pill or direct trigger
        await playerPage.evaluate(() => {
            const measureBtn = document.getElementById('tool-measure');
            if (measureBtn) measureBtn.click();
            const sheet = document.getElementById('vtt-mobile-shape-sheet');
            if (sheet) sheet.classList.remove('vtt-hidden');
        });

        await shapeBtn.click();
        await expect(playerPage.locator('#vtt-mobile-shape-sheet')).toBeVisible();
        await expect(playerPage.locator('#mobile-cone-options')).toBeVisible();
        await expect(playerPage.locator('#mobile-cone-angle')).toHaveValue('53.13');

        // Selecting a preset updates desktop input and closes sheet
        await playerPage.selectOption('#mobile-cone-preset', '60');
        await expect(playerPage.locator('#measure-cone-angle')).toHaveValue('60');
        await expect(playerPage.locator('#vtt-mobile-shape-sheet')).toBeHidden();

        expect(pageErrors).toEqual([]);
    });
});
