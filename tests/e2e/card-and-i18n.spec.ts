import { test, expect } from '@playwright/test';

const PASSWORD = 'Solucien!Demo2026';

test('bank card animates presets and flips to show CVC on focus', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto('/checkout?topup=1');
  await page.getByRole('button', { name: /^Pay / }).click();
  await expect(page).toHaveURL(/\/pay\/sandbox\//);

  await page.getByRole('button', { name: 'Visa', exact: true }).click();
  await expect(page.locator('.pay-card-scene')).toHaveAttribute('data-variant', 'obsidian');
  await expect(page.locator('.pay-card-brand')).toHaveText('VISA');

  await page.locator('#sb-cvc').click();
  await expect(page.locator('.pay-card-flipper')).toHaveClass(/is-flipped/);
  await expect(page.locator('.pay-card-cvc-val')).toHaveText('424');

  await page.getByRole('button', { name: 'Declined', exact: true }).click();
  await expect(page.locator('.pay-card-scene')).toHaveAttribute('data-variant', 'crimson');
  await expect(page.locator('.pay-card-flipper')).not.toHaveClass(/is-flipped/);
});

test('language toggle switches between EN, AF, and FR and account 2FA UI renders', async ({ page }) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: 'Primary' });
  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('option', { name: /Français/i }).click();
  await expect(sidebar.getByRole('link', { name: /Tout parcourir/i })).toBeVisible();

  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('option', { name: /Afrikaans/i }).click();
  await expect(sidebar.getByRole('link', { name: /Blaai deur alles/i })).toBeVisible();

  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('option', { name: /English/i }).click();
  await expect(sidebar.getByRole('link', { name: /Browse all/i })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto('/account');
  await expect(page.getByRole('heading', { name: /account/i }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /set up authenticator/i })).toBeVisible();
});
