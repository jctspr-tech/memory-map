import { test, expect } from '@playwright/test';
import { mockBackend } from './mock-backend.mjs';
import { login, draft, card, openPlace, viewPhoto, deleteVisit } from './ui.mjs';

test('smoke: login at desktop and mobile widths', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/');
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expect(page.getByRole('heading', { name: 'Ваша маленькая вселенная', exact: true })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeEditable();
    await expect(page.getByLabel('Пароль', { exact: true })).toHaveAttribute('type', 'password');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
test('mocked: wrong password leaves login available', async ({ page }) => {
  const backend = await mockBackend(page); backend.controls.badPassword = true;
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill('a@example.test');
  await page.getByLabel('Пароль', { exact: true }).fill('bad-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toHaveCount(0);
});
test('smoke: authenticated map and form at mobile width', async ({ page }) => {
  await mockBackend(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await expect(page.getByRole('region', { name: /^Интерактивная карта/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Подсказка', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await draft(page, 'E2E mobile');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Отменить ввод', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ваши места', exact: true })).toBeVisible();
});
test('mocked: create photo, reload, edit cancel/save, delete cancel/confirm', async ({ page }) => {
  const backend = await mockBackend(page), marker = 'E2E mocked прогулка';
  await login(page); await draft(page, marker);
  await page.getByRole('checkbox', { name: 'QA участник', exact: true }).check();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(card(page, marker)).toBeVisible();
  await viewPhoto(page, marker);
  await page.reload(); await openPlace(page, marker); await viewPhoto(page, marker);
  const original = structuredClone(backend.diary.visits[0]);
  await card(page, marker).getByRole('button', { name: /^Редактировать:/ }).click();
  await page.getByLabel(/^Название воспоминания/).fill('unsaved');
  await page.getByRole('button', { name: 'Отменить ввод', exact: true }).click();
  await expect(card(page, marker)).toBeVisible();
  expect(backend.diary.visits[0]).toEqual(original);
  await card(page, marker).getByRole('button', { name: /^Редактировать:/ }).click();
  await page.getByLabel(/^Заметка/).fill('Сохраненная правка');
  await page.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
  await expect(card(page, marker).getByText('Сохраненная правка', { exact: true })).toBeVisible();
  expect(backend.diary.visits[0].id).toBe(original.id);
  expect(backend.diary.visits[0].revision).toBe(original.revision + 1);
  await deleteVisit(page, marker, true);
  expect(backend.diary.visits).toHaveLength(0); expect(backend.diary.places).toHaveLength(0);
  expect(backend.stats.uploads).toBe(1);
});
test('mocked: missing/future date retains draft and photo without mutation', async ({ page }) => {
  const backend = await mockBackend(page);
  await login(page); await draft(page, 'E2E validation');
  for (const date of ['', '2099-01-01']) {
    await page.getByLabel('Дата *', { exact: true }).fill(date);
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByLabel('Дата *', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel(/^Название воспоминания/)).toHaveValue('E2E validation');
    await expect(page.getByRole('img', { name: 'Предпросмотр: e2e-pixel.png', exact: true })).toBeVisible();
  }
  expect(backend.stats.begins).toBe(0);
  await page.getByLabel('Дата *', { exact: true }).fill('2020-01-02');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(card(page, 'E2E validation')).toBeVisible();
});
test('mocked: network error retains input; lost finalize recovers one saved visit', async ({ page }) => {
  const backend = await mockBackend(page);
  await login(page); await draft(page, 'E2E retry');
  backend.controls.failBegin = true;
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Повторить сохранение', exact: true })).toBeEnabled();
  await expect(page.getByLabel(/^Название воспоминания/)).toHaveValue('E2E retry');
  await expect(page.getByRole('img', { name: 'Предпросмотр: e2e-pixel.png', exact: true })).toBeVisible();
  backend.controls.loseFinalize = true;
  await page.getByRole('button', { name: 'Повторить сохранение', exact: true }).click();
  await expect(card(page, 'E2E retry')).toBeVisible();
  expect(backend.stats.creates).toBe(1); expect(backend.stats.uploads).toBe(1);
  expect(backend.stats.finalizes).toBe(1); expect(backend.ops.size).toBe(1);
});

// The real UI must acknowledge a successful check even when no quota was freed.
test('mocked: cleanup check shows progress, retained reserve, completion and retry after failure', async ({ page }) => {
  await mockBackend(page);
  await login(page);
  let requested;
  const waiting = new Promise(resolve => { requested = resolve; });
  let held;
  await page.route('**/functions/v1/memory-media/recover', route => { held = route; requested(); });
  await page.getByRole('button', { name: 'Проверить очистку', exact: true }).click();
  await waiting;
  await expect(page.getByRole('button', { name: 'Проверяем…', exact: true })).toBeDisabled();
  await held.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({
    operations: [{ id: 'existing-unknown', state: 'cancelled_pending' }],
    charged_bytes: 15728640, quota_bytes: 300000000, cleanup_pending: true,
  }) });
  await expect(page.getByText('Проверка завершена. Очистка пока не завершена: резерв удерживается, новые записи доступны в остатке квоты.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Проверить очистку', exact: true })).toBeEnabled();
  await page.unroute('**/functions/v1/memory-media/recover');
  await page.route('**/functions/v1/memory-media/recover', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ operations: [], charged_bytes: 0, quota_bytes: 300000000, cleanup_pending: false }),
  }));
  await page.getByRole('button', { name: 'Проверить очистку', exact: true }).click();
  await expect(page.getByText('Проверка завершена. Незавершенной очистки нет.', { exact: true })).toBeVisible();
  await page.unroute('**/functions/v1/memory-media/recover');
  await page.route('**/functions/v1/memory-media/recover', route => route.abort('failed'));
  await page.getByRole('button', { name: 'Проверить очистку', exact: true }).click();
  await expect(page.getByText(/Нет ответа сервера\. Проверьте соединение/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Проверить очистку', exact: true })).toBeEnabled();
});
