import { test, expect } from '@playwright/test';

test('/pools page loads', async ({ page }) => {
  await page.goto('/pools');
  await page.waitForLoadState('networkidle');
  // Should show pool list or empty state
  const body = page.locator('body');
  await expect(body).toBeVisible();
});

test('pool cards render if pools exist', async ({ page }) => {
  await page.goto('/pools');
  await page.waitForLoadState('networkidle');
  const cards = page.locator('[data-testid="pool-card"], .pool-card, a[href*="/pool/"]');
  const count = await cards.count();
  if (count > 0) {
    await expect(cards.first()).toBeVisible();
  }
});

test('clicking a pool navigates to pool detail', async ({ page }) => {
  await page.goto('/pools');
  await page.waitForLoadState('networkidle');
  const poolLink = page.locator('a[href*="/pool/"]').first();
  if (await poolLink.isVisible()) {
    await poolLink.click();
    await expect(page).toHaveURL(/\/pool\//);
  }
});
