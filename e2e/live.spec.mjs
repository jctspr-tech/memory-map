import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { login, draft, card, openPlace, viewPhoto, deleteVisit } from './ui.mjs';
import { liveAudit } from './live-audit.mjs';

test('live: real UI login, photo, validation, reload, optional B, confirmed delete', async ({ page }) => {
  const marker = `E2E-${randomUUID()}`;
  const audit = liveAudit(page, marker);
  let before, beforeB, photo, privateAccess, completed = false, bChecked = false, baselineRestored = false;
  let phase = 'login';
  try {
    try {
      if (process.env.E2E_EMAIL_B && process.env.E2E_PASSWORD_B) {
        await login(page, process.env.E2E_EMAIL_B, process.env.E2E_PASSWORD_B);
        beforeB = await audit.snapshot();
        await page.getByRole('button', { name: 'Выйти', exact: true }).click();
      }
      await login(page, process.env.E2E_EMAIL_A, process.env.E2E_PASSWORD_A);
      before = await audit.snapshot();
      // Read existing people. Never create a person for a disposable browser test.
      assert(!before.recovery.operations.some(op => ['uploading', 'sealed'].includes(op.state)), 'Existing unfinished save requires user review');
      phase = 'draft-and-validation';
      await draft(page, marker);
      const person = before.diary.people[0];
      if (person) await page.getByRole('checkbox', { name: person.name, exact: true }).check();
      await page.getByLabel('Дата *', { exact: true }).fill('2099-01-01');
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(page.getByLabel('Дата *', { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByLabel(/^Название воспоминания/)).toHaveValue(marker);
      await expect(page.getByRole('img', { name: 'Предпросмотр: e2e-pixel.png', exact: true })).toBeVisible();
      audit.unchanged(before, await audit.snapshot());
      phase = 'save-and-photo';
      await page.getByLabel('Дата *', { exact: true }).fill('2020-01-02');
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(card(page, marker)).toBeVisible();
      await viewPhoto(page, marker);
      const saved = (await audit.snapshot()).diary.visits.filter(v => v.title === marker);
      assert.equal(saved.length, 1); photo = await audit.verifyPhoto(saved[0]);
      phase = 'reload';
      await page.reload(); await openPlace(page, marker); await viewPhoto(page, marker);
      const reloaded = (await audit.snapshot()).diary.visits.find(v => v.id === saved[0].id);
      assert.deepEqual(reloaded, saved[0]);
      if (process.env.E2E_EMAIL_B && process.env.E2E_PASSWORD_B) {
        phase = 'account-b';
        await page.getByRole('button', { name: 'Выйти', exact: true }).click();
        await login(page, process.env.E2E_EMAIL_B, process.env.E2E_PASSWORD_B);
        const b = await audit.snapshot();
        audit.unchanged(beforeB, b);
        privateAccess = await audit.foreignPhotoDenied(saved[0].media[0]);
        assert(!b.diary.visits.some(v => v.id === saved[0].id || v.title === marker));
        await expect(page.getByRole('button', { name: `${marker} Посещений: 1`, exact: true })).toHaveCount(0);
        bChecked = true;
        await page.getByRole('button', { name: 'Выйти', exact: true }).click();
        await login(page, process.env.E2E_EMAIL_A, process.env.E2E_PASSWORD_A);
        await openPlace(page, marker);
      }
      phase = 'delete-and-baseline';
      await deleteVisit(page, marker, true);
      audit.unchanged(before, await audit.snapshot());
      completed = true; baselineRestored = true;
    } finally {
      // A failure is still a failure. No retries to hide it. Resolve only this
      // run's recorded operations and known visit through the normal contract.
      try {
        if (!completed && before) {
          // Reload avoids unsaved form/disabled logout controls after failure.
          await page.goto('/');
          const logout = page.getByRole('button', { name: 'Выйти', exact: true });
          const signIn = page.getByRole('button', { name: 'Войти', exact: true });
          await expect(logout.or(signIn)).toBeVisible();
          if (await logout.count()) await logout.click();
          await login(page, process.env.E2E_EMAIL_A, process.env.E2E_PASSWORD_A);
          await audit.cleanupKnown();
          audit.unchanged(before, await audit.snapshot());
          baselineRestored = true;
        }
      } finally {
        audit.record({ status: completed ? 'passed' : 'failed', phase, bChecked, photo, privateAccess, baselineRestored,
          baseline: before ? { visits: before.diary.visits.length, people: before.diary.people.length, chargedBytes: before.recovery.charged_bytes, pending: before.recovery.operations.length } : null,
          baselineB: beforeB ? { visits: beforeB.diary.visits.length, people: beforeB.diary.people.length, chargedBytes: beforeB.recovery.charged_bytes, pending: beforeB.recovery.operations.length } : null });
      }
    }
  } catch {
    // Never let filled values, JWT headers or raw server responses reach Playwright's error-context artifact.
    throw new Error(`Live stage ${phase} failed. See sanitized outputs/E2E-*.json.`);
  }
});
