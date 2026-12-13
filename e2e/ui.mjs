import { expect } from '@playwright/test';
import { photo } from './fixtures.mjs';

export async function login(page, email = 'a@example.test', password = 'synthetic-password') {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ваши места', exact: true })).toBeVisible();
}
export async function draft(page, marker) {
  await page.getByRole('button', { name: 'Добавить воспоминание', exact: true }).first().click();
  await page.getByRole('button', { name: 'Выбрать точку на карте', exact: true }).click();
  // The actual public keyboard path, no React internals or scripted event setter.
  await page.getByRole('region', { name: /^Интерактивная карта/ }).press('Enter');
  await page.getByLabel('Название места *', { exact: true }).fill(marker);
  await page.getByLabel('Дата *', { exact: true }).fill('2020-01-02');
  await page.getByLabel('Время *', { exact: true }).fill('12:30');
  await page.getByLabel(/^Название воспоминания/).fill(marker);
  await page.getByLabel(/^Заметка/).fill('Синтетическое воспоминание для автоматической проверки');
  await page.getByLabel('Добавить фото и видео', { exact: true }).setInputFiles(photo);
  await expect(page.getByRole('img', { name: 'Предпросмотр: e2e-pixel.png', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeEnabled();
}
export const card = (page, marker) => page.locator('.visit-card').filter({ has: page.getByRole('heading', { name: marker, exact: true }) });
export async function openPlace(page, marker) {
  await page.getByRole('button', { name: `${marker} Посещений: 1`, exact: true }).click();
  await expect(card(page, marker)).toBeVisible();
}
export async function viewPhoto(page, marker) {
  const visit = card(page, marker);
  await visit.getByRole('button', { name: 'Открыть вложения (1)', exact: true }).click();
  const opener = visit.getByRole('button', { name: 'Открыть e2e-pixel.png', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'e2e-pixel.png', exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.getByRole('img').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
}
export async function deleteVisit(page, marker, cancelFirst = false) {
  await card(page, marker).getByRole('button', { name: /^Удалить:/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Удалить посещение?', exact: true });
  await expect(dialog.getByRole('button', { name: 'Отмена', exact: true })).toBeFocused();
  if (cancelFirst) {
    await page.keyboard.press('Escape');
    await expect(card(page, marker)).toBeVisible();
    await card(page, marker).getByRole('button', { name: /^Удалить:/ }).click();
  }
  await dialog.getByRole('button', { name: 'Удалить посещение', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText(/^Посещение удалено\./)).toBeVisible();
  await expect(card(page, marker)).toHaveCount(0);
}
