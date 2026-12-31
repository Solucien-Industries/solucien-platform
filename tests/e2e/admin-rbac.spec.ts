import { test, expect } from '@playwright/test';

const PASSWORD = 'Solucien!Demo2026';
const login = async (page: import('@playwright/test').Page, email: string) => {
  await page.goto('http://localhost:5174/login');
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
};

test('a catalogue editor sees only the areas their role allows', async ({ page }) => {
  await login(page, 'editor@solucien.test');
  await expect(page.getByRole('link', { name: 'Templates' })).toBeVisible();
  for (const name of ['Roles & permissions', 'Platform settings', 'Payments', 'Audit log']) await expect(page.getByRole('link', { name })).toHaveCount(0);
});

test('customers cannot use the admin panel', async ({ page }) => {
  await login(page, 'customer@solucien.test');
  await expect(page.getByText(/cannot access the admin panel/i)).toBeVisible();
});

test('super admin can review the template workflow and the audit log', async ({ page }) => {
  await login(page, 'admin@solucien.test');
  await page.getByRole('link', { name: 'Templates' }).click();
  await page.getByText('Restaurant Ordering App').click();
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
});
