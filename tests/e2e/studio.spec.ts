import { test, expect } from '@playwright/test';

const PASSWORD = 'Solucien!Demo2026';

test('live split-screen studio customizes presets, previews devices, and shares a client review link', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto('/templates/corporate-website/start');
  await expect(page.getByText(/Live customizer studio/i)).toBeVisible();

  await page.getByRole('button', { name: /Midnight SaaS/i }).click();
  await page.getByRole('button', { name: 'Mobile preview' }).click();
  await expect(page.locator('.studio-canvas')).toHaveClass(/device-mobile/);

  await page.getByRole('button', { name: /Share preview/i }).click();
  const openLink = page.getByRole('link', { name: 'Open preview' });
  await expect(openLink).toBeVisible();
  const href = await openLink.getAttribute('href');
  expect(href).toMatch(/\/preview\//);

  await page.goto(href!);
  await expect(page.getByText('Client review preview')).toBeVisible();
  await page.getByLabel('Your name').fill('Sarah');
  await page.getByLabel('Feedback').fill('Looks crisp on mobile.');
  await page.getByRole('button', { name: /Post feedback/i }).click();
  await expect(page.getByText('Looks crisp on mobile.')).toBeVisible();
});

test('marketplace compare tray opens side-by-side modal', async ({ page }) => {
  await page.goto('/templates');
  const compareBtns = page.locator('.tpl-cmp');
  await expect(compareBtns.first()).toBeVisible();
  await compareBtns.nth(0).click();
  await compareBtns.nth(1).click();

  const tray = page.getByRole('region', { name: 'Template comparison tray' });
  await expect(tray).toContainText('Compare (2/3)');
  await tray.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('dialog')).toContainText('Side-by-side comparison');
});
