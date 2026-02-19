import { test, expect } from '@playwright/test';

test('homepage loads with MnM in title', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/MnM/i);
});

test('navbar renders with expected links', async ({ page }) => {
  await page.goto('/');
  const nav = page.locator('nav');
  await expect(nav).toBeVisible();
  for (const label of ['Pools', 'Positions', 'Analytics', 'Backtest']) {
    await expect(nav.getByText(label, { exact: false })).toBeVisible();
  }
});

const routes = ['/', '/pools', '/positions', '/analytics', '/backtest'];

for (const route of routes) {
  test(`${route} loads without console errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(route);
    await page.waitForLoadState('networkidle');
    // Filter out known noisy errors (wallet adapter, etc)
    const real = errors.filter(e => !e.includes('Failed to fetch') && !e.includes('wallet'));
    expect(real).toHaveLength(0);
  });
}
