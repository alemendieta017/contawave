import { expect, test } from '@playwright/test';

const TEST_EMAIL = process.env.E2E_EMAIL ?? 'test@sistema.com';
const TEST_PASSWORD = process.env.E2E_PASSWORD ?? 'password123';
const EVIDENCE_DIR = 'docs/specs/active/SCO-61-saldo-inicial-caja-anual-futuro/evidence';

test.describe('Cash Flow future period opening balance carry-forward (SCO-61)', () => {
  test('carries forward latest liquid closing balance into future periods without errors or overflow', async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/auth/refresh')) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/login');
    await page.locator('input[type="email"]').fill(TEST_EMAIL);
    await page.locator('input[type="password"]').fill(TEST_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });

    const cashFlowResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/reports/cash-flow/real-vs-projected') && res.status() === 200,
    );
    await page.goto('/reports/cash-flow');
    await cashFlowResponsePromise;

    const isMobile = testInfo.project.name.includes('mobile');
    const nextButton = page.locator('button[title="Siguiente"]');

    if (isMobile) {
      // Mobile uses the single-month card view (< Mes Año >); advance past seeded 2027-12 to 2028-01
      let reached2028 = false;

      for (let step = 0; step < 20; step++) {
        const labelText = (
          await page.locator('button[title="Anterior"] + span').innerText()
        ).trim();
        if (labelText.includes('2028')) {
          reached2028 = true;
          break;
        }
        await nextButton.click();
      }

      expect(reached2028).toBe(true);
      await expect(page.getByText('Saldo Inicial', { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByText(/38[.,]575[.,]000/).first()).toBeVisible({ timeout: 10000 });
      await page.screenshot({ path: `${EVIDENCE_DIR}/mobile-future-2028.png`, fullPage: true });
    } else {
      await page.getByRole('button', { name: 'Anual', exact: true }).click();
      await expect(page.getByText('Saldo Inicial', { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });

      // Advance forward year by year until we reach 2030 (seeded data ends at 2027-12)
      let reached2030 = false;
      let lastInitialCash = 0;

      for (let step = 0; step < 10; step++) {
        const labelText = (
          await page.locator('button[title="Anterior"] + span').innerText()
        ).trim();
        if (labelText.includes('2030')) {
          reached2030 = true;
          break;
        }
        const nextResPromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/reports/cash-flow/real-vs-projected') && res.status() === 200,
        );
        await nextButton.click();
        const nextRes = await nextResPromise;
        const body = (await nextRes.json()) as {
          months: Array<{ periodName: string; initialCash: number; finalCash: number }>;
        };
        if (body.months.length > 0) {
          expect(body.months[0].periodName.startsWith('20')).toBe(true);
          lastInitialCash = body.months[0].initialCash;
        }
      }

      expect(reached2030).toBe(true);
      expect(lastInitialCash).toBe(38575000);
      await expect(page.getByText(/38[.,]575[.,]000/).first()).toBeVisible({ timeout: 10000 });
      await page.screenshot({ path: `${EVIDENCE_DIR}/desktop-annual-2030.png`, fullPage: true });

      // Verify Cuatrimestral rolling mode stays at 38.575.000
      const rollingResPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/reports/cash-flow/real-vs-projected') &&
          res.url().includes('rolling=true') &&
          res.status() === 200,
      );
      await page.getByRole('button', { name: 'Cuatrimestral', exact: true }).click();
      const rollingRes = await rollingResPromise;
      const rollingBody = (await rollingRes.json()) as {
        months: Array<{ initialCash: number; finalCash: number }>;
      };
      expect(rollingBody.months[0].initialCash).toBe(38575000);
    }

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
