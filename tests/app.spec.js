
import { test, expect } from '@playwright/test';

test('Incident creation page should load correctly', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Live Incident Response' })
  ).toBeVisible();

  await expect(
    page.getByRole('heading', { name: 'Create New Incident' })
  ).toBeVisible();

  await expect(page.getByText('Organizer Name *')).toBeVisible();
  await expect(page.getByText('Incident Title *')).toBeVisible();
});

test('Incident form should validate required fields', async ({ page }) => {
  await page.goto('/');

  const organizer = page.getByPlaceholder('e.g. Capt. Sarah Rao');
  const title = page.getByPlaceholder('e.g. Warehouse Sector 4 Fire Response');

  await expect(organizer).toHaveAttribute('required', '');
  await expect(title).toHaveAttribute('required', '');

  expect(await organizer.evaluate((el) => el.checkValidity())).toBe(false);
  expect(await title.evaluate((el) => el.checkValidity())).toBe(false);
});
test('Backend API should be healthy', async ({ request }) => {
  const response = await request.get('http://localhost:4001/api/health');

  expect(response.ok()).toBeTruthy();

  const data = await response.json();

  console.log('Backend Health:', data);
});
test('User should be able to create an incident', async ({ page }) => {
  await page.goto('/');

  const incidentTitle = `Test Incident ${Date.now()}`;

  await page.getByPlaceholder('e.g. Capt. Sarah Rao').fill('Test Organizer');

  await page
    .getByPlaceholder('e.g. Warehouse Sector 4 Fire Response')
    .fill(incidentTitle);

  await page
    .getByRole('button', { name: 'Create Incident & Generate Invite Link' })
    .click();

await expect(
  page.getByRole('heading', { name: incidentTitle, exact: true })
).toBeVisible({
  timeout: 10000,
});

});