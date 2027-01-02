import { test, expect } from '@playwright/test';

const PASSWORD = 'Solucien!Demo2026';

test('customer discovers a template, creates a project and sees it become ready', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /start from a proven foundation/i })).toBeVisible();
  await page.getByRole('searchbox', { name: /search templates/i }).fill('booking');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('link', { name: /Booking & Scheduling/ }).first().click();
  await page.getByRole('button', { name: /use this template/i }).click();

  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByLabel(/project name/i).fill('E2E Salon');
  await page.getByLabel(/business name/i).fill('E2E Salon');
  await page.getByLabel(/default time zone/i).fill('Africa/Johannesburg');
  await page.getByRole('button', { name: 'Create project' }).click();

  await expect(page.getByRole('heading', { name: 'E2E Salon' })).toBeVisible();
  await expect(page.getByText('Your repository')).toBeVisible({ timeout: 20_000 });
});

test('failed provisioning can be retried without duplicating the repository', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/templates/corporate-website/start');
  await page.getByLabel(/project name/i).fill('Fail Once Co');
  await page.getByLabel(/business name/i).fill('Fail Once Co');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText(/setup didn’t finish/i)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /retry safely/i }).click();
  await expect(page.getByText('Your repository')).toBeVisible({ timeout: 20_000 });
});

test('checkout with a sandbox payment unlocks a paid template', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('customer@solucien.test');
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/checkout?template=storefront-commerce');
  await page.getByRole('button', { name: /^Pay / }).click();
  await page.getByRole('button', { name: /simulate successful payment/i }).click();
  await expect(page.getByText('Payment received')).toBeVisible({ timeout: 15_000 });
});
