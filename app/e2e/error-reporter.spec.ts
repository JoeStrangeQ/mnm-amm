import { test, expect } from '@playwright/test';

test('error toast appears when JS error is thrown', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  // Trigger a JS error
  await page.evaluate(() => {
    setTimeout(() => { throw new Error('Test error for e2e'); }, 0);
  });
  // Wait for toast
  const toast = page.getByText(/error detected/i);
  await expect(toast).toBeVisible({ timeout: 5000 });
});

test('/api/error-report endpoint responds to POST', async ({ request }) => {
  const res = await request.post('/api/error-report', {
    data: {
      message: 'E2E test error',
      stack: 'test stack',
      url: 'http://localhost:3000/test',
      timestamp: new Date().toISOString(),
    },
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.ok).toBe(true);
});
