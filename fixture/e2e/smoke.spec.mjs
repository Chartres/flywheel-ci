import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
test('built page renders in chromium', async ({ page }) => {
  await page.goto(pathToFileURL('dist/index.html').href);
  await expect(page.locator('h1')).toHaveText('ok');
});
