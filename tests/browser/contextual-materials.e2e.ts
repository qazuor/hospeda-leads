import { test, expect } from '@playwright/test';
import superjson from 'superjson';
import {isPresenceRequest} from './support/presence';
import {shellStub} from './support/shell';

// Spec 89 retired the library: /library lands on «Material de venta». Spec 111 removed the documents section of the business record,
// so the legacy linked documents are no longer shown there.
for (const width of [1280, 390]) test(`retired library sends sellers to sales material at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.addInitScript(() => { localStorage.setItem('hospeda-live-mode', 'off'); localStorage.setItem('hospeda-theme-mode', 'light'); });
  const errors: string[] = [], writes: unknown[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const material = { id: '0b4fd1c8-0a5e-4f2b-9d1e-7d4b8c6a1f20', title: 'Video institucional', description: 'Para la primera reunión', kind: 'deliverable', source: 'url', status: 'active', archivedAt: null, archivedByEmail: null, revision: 1, createdByEmail: 'admin@example.com', createdAt: new Date(), updatedAt: new Date(), hasCover: false, categories: [{ id: '1', name: 'Videos', active: true }], currentVersion: { id: '5c0c1f86-2b1b-4b55-8d55-2a8f7f6b9e11', version: 1, url: 'https://example.com/video', fileName: null, mimeType: null, byteSize: null, actorEmail: 'admin@example.com', createdAt: new Date() } };
  await page.route('**/_api/**', async route => {
    const url = new URL(route.request().url()); let data: unknown = shellStub({ pathname: url.pathname }) ?? {};
    if (route.request().method() === 'POST' && !isPresenceRequest(route.request().url())) writes.push(route.request().postData());
    if (url.pathname.endsWith('/auth/session')) data = { user: { id: 3, email: 'owner@example.com', displayName: 'Owner', role: 'user' } };
    else if (url.pathname.endsWith('/sales_materials')) data = { materials: [material], categories: material.categories, limits: { maxUploadBytes: 524288000, maxCoverBytes: 1048576, storageConfigured: true } };
    await route.fulfill({ contentType: 'application/json', body: superjson.stringify(data) });
  });
  await page.goto('/library');
  await expect(page).toHaveURL(/\/sales-material$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Material', exact: true })).toBeVisible();
  const materialCard = page.getByRole('article', { name: material.title });
  await expect(materialCard).toContainText('Entregable');
  await expect(materialCard.getByRole('link', { name: 'Ver', exact: true })).toHaveAttribute('href', '/_api/sales_materials/file?versionId=' + material.currentVersion.id + '&disposition=inline');
  await expect(page.getByRole('button', { name: 'Subir material', exact: true })).toHaveCount(0);
  await page.evaluate(() => document.body.classList.add('dark'));
  await page.screenshot({ path: `test-results/sales-material-${width}-dark.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
