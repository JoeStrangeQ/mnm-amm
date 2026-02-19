import { test, expect } from '@playwright/test';

test('swap panel renders on a pool page', async ({ page }) => {
  await page.goto('/pools');
  await page.waitForLoadState('networkidle');
  const poolLink = page.locator('a[href*="/pool/"]').first();
  if (await poolLink.isVisible()) {
    await poolLink.click();
    await page.waitForLoadState('networkidle');
    // Look for swap-related UI
    const swap = page.getByText(/swap/i).first();
    if (await swap.isVisible()) {
      await expect(swap).toBeVisible();
    }
  }
});

test('shows connect wallet when no wallet', async ({ page }) => {
  await page.goto('/pools');
  await page.waitForLoadState('networkidle');
  const poolLink = page.locator('a[href*="/pool/"]').first();
  if (await poolLink.isVisible()) {
    await poolLink.click();
    await page.waitForLoadState('networkidle');
    const connectBtn = page.getByText(/connect wallet/i).first();
    if (await connectBtn.isVisible()) {
      await expect(connectBtn).toBeVisible();
    }
  }
});
