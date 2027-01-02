import { expect, test } from '@playwright/test';

const TEST_EMAIL = process.env.E2E_EMAIL ?? 'test@sistema.com';
const TEST_PASSWORD = process.env.E2E_PASSWORD ?? 'password123';
const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:3011/api';
const EVIDENCE_DIR =
  'docs/specs/active/CW-001-calculadora-unificada-cuotas-prestamos-tarjetas/evidence';

async function login(
  page: import('@playwright/test').Page,
  request: import('@playwright/test').APIRequestContext,
): Promise<string> {
  const apiLoginRes = await request.post(`${API_BASE}/auth/login`, {
    data: { email: TEST_EMAIL, password: TEST_PASSWORD },
  });
  expect(apiLoginRes.status()).toBe(200);
  const loginData = (await apiLoginRes.json()) as { access_token: string };

  await page.goto('/login');
  await page.locator('input[type="email"]').fill(TEST_EMAIL);
  await page.locator('input[type="password"]').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });

  return loginData.access_token;
}

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

function attachErrorCollectors(page: import('@playwright/test').Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    const url = res.url();
    if (
      res.status() >= 400 &&
      !url.includes('/auth/refresh') &&
      !url.includes('/prototipo/cuotas')
    ) {
      failedResponses.push(`${res.status()} ${url}`);
    }
  });

  return { consoleErrors, pageErrors, failedResponses };
}

test.describe('CW-001 Unified Installment Calculator E2E', () => {
  test('prototype removed & loans unified calculator with custom charge + override persistence', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(90000);
    const isMobile = testInfo.project.name.includes('mobile');
    await page.setViewportSize(
      isMobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    );
    const token = await login(page, request);
    const { consoleErrors, pageErrors, failedResponses } = attachErrorCollectors(page);
    const createdLoanIds: string[] = [];

    try {
      // 1. Verify /prototipo/cuotas does NOT exist (404)
      const protoRes = await request.get('/prototipo/cuotas');
      expect(protoRes.status()).toBe(404);

      // 2. Loans: /loans/new
      await page.goto('/loans/new');
      await expect(page.getByLabel('Nombre del préstamo')).toBeVisible({ timeout: 15000 });

      // AC-01 / AC-03 / AC-12: blank state, no Auto badges, no forbidden copy
      await expect(page.getByText('Auto', { exact: true })).toHaveCount(0);
      await expect(page.getByText(/Escribí lo que sepas/i)).toHaveCount(0);
      await expect(page.getByText(/Cómo funciona/i)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Calcular$/i })).toHaveCount(0);
      await assertNoHorizontalOverflow(page);

      // Enter loan name, count = 18, pmt = 850000
      const loanName = `QA Loan ${isMobile ? 'Mobile' : 'Desktop'} ${Date.now()}`;
      await page.getByLabel('Nombre del préstamo').fill(loanName);
      const countInput = page.getByLabel('Cantidad de cuotas');
      await countInput.click();
      await countInput.fill('18');
      await countInput.blur();

      const pmtInput = page.getByLabel('Cuota mensual');
      await pmtInput.click();
      await pmtInput.fill('850000');

      // AC-01: Immediate calculation without Calcular button, Auto badges appear, Estimado shown
      await expect(
        page.getByText('Auto', { exact: true }).filter({ visible: true }).first(),
      ).toBeVisible();
      await expect(
        page
          .getByText(/12[.,]743[.,]227/)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      await expect(
        page
          .getByText(/Estimado/i)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();

      // AC-14 (REQ-26): RateInput typing 024 -> 24, clearing returns to Auto without staying 0
      const rateInput = page.getByLabel('Tasa anual');
      await rateInput.click();
      await rateInput.fill('024');
      await expect(rateInput).toHaveValue('24');
      await rateInput.fill('');
      await expect(rateInput).toHaveValue('');
      await rateInput.blur();
      await expect(rateInput).toHaveValue('24');

      // AC-05: Add custom charge "Seguro" 25000 included (default) via AccountPickerSheet
      await page.getByRole('button', { name: /Agregar cargo del banco/i }).click();
      await page.getByLabel('Nombre del cargo').fill('Seguro');
      await page
        .getByRole('combobox')
        .filter({ hasText: /Elegir categoría/i })
        .click();
      const pickerDialog = page.getByRole('dialog');
      await expect(pickerDialog).toBeVisible();
      await pickerDialog
        .getByRole('option', { name: /Seguros/i })
        .first()
        .click();

      const chargeAmtInput = page.getByLabel('Monto por mes');
      await chargeAmtInput.click();
      await chargeAmtInput.fill('25000');
      await page.getByRole('button', { name: 'Agregar', exact: true }).click();

      // Capital drops from 12.743.227 to 12.368.426
      await expect(
        page
          .getByText(/12[.,]368[.,]426/)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();

      // AC-07: Optional startNumber #7
      const startNumInput = page.getByPlaceholder(/Ej\. 7 si ya pagaste 6/i);
      await startNumInput.fill('7');

      if (isMobile) {
        await assertNoHorizontalOverflow(page);
        await page.screenshot({
          path: `${EVIDENCE_DIR}/loan-mobile-levers.png`,
          fullPage: true,
        });

        const planTab = page.getByRole('button', { name: /Plan \(18\)/i });
        const tabBox = await planTab.boundingBox();
        expect(tabBox?.height ?? 0).toBeGreaterThanOrEqual(44);
        await planTab.click();
        await assertNoHorizontalOverflow(page);

        await expect(
          page.getByText('#7', { exact: true }).filter({ visible: true }).first(),
        ).toBeVisible();
        await page.screenshot({
          path: `${EVIDENCE_DIR}/loan-mobile-plan-list.png`,
          fullPage: true,
        });

        await page.getByRole('button', { name: /#9/ }).click();
        const rowSheet = page.getByRole('dialog', { name: /Editar cuota #9/i });
        await expect(rowSheet).toBeVisible();
        const seguroCell = rowSheet.getByLabel('Seguro cuota 9');
        await seguroCell.click();
        await seguroCell.fill('40000');
        await rowSheet.getByRole('button', { name: 'Guardar', exact: true }).click();
        await expect(rowSheet).toBeHidden();
        await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();
      } else {
        await expect(
          page.getByText('#7', { exact: true }).filter({ visible: true }).first(),
        ).toBeVisible();
        const seguroRow9 = page.getByRole('textbox', { name: 'Seguro cuota 9', exact: true });
        await seguroRow9.click();
        await seguroRow9.fill('40000');
        await seguroRow9.blur();
        await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();

        await rateInput.click();
        await rateInput.fill('20');
        await rateInput.blur();
        await expect(
          page.getByRole('textbox', { name: 'Seguro cuota 9', exact: true }),
        ).toHaveValue('40.000');

        await page.screenshot({
          path: `${EVIDENCE_DIR}/loan-desktop-calculator.png`,
          fullPage: true,
        });
        await assertNoHorizontalOverflow(page);
      }

      // Save loan
      const createLoanResPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/loans') &&
          res.request().method() === 'POST' &&
          res.status() === 201,
      );
      await page.getByRole('button', { name: /Guardar préstamo/i }).click();
      const createLoanRes = await createLoanResPromise;
      const createdLoan = (await createLoanRes.json()) as { id: string };
      createdLoanIds.push(createdLoan.id);
      await page.waitForURL((url) => url.pathname.includes(`/loans/${createdLoan.id}`), {
        timeout: 15000,
      });

      // AC-06: Reopen edit page and verify custom charge rule AND manual override survived
      await page.goto(`/loans/${createdLoan.id}/edit`);
      await expect(page.getByLabel('Nombre del préstamo')).toHaveValue(loanName, {
        timeout: 15000,
      });
      await expect(page.getByText('Seguro', { exact: true }).first()).toBeVisible();
      if (isMobile) {
        await page.getByRole('button', { name: /Plan \(18\)/i }).click();
      }
      await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();
      if (!isMobile) {
        await expect(
          page.getByRole('textbox', { name: 'Seguro cuota 9', exact: true }),
        ).toHaveValue('40.000');

        // AC-06: Move lever after reopen and verify custom charge rule + override survive recalculation
        const editRateInput = page.getByLabel('Tasa anual');
        await editRateInput.click();
        await editRateInput.fill('22');
        await editRateInput.blur();
        await expect(
          page.getByRole('textbox', { name: 'Seguro cuota 9', exact: true }),
        ).toHaveValue('40.000');
        await expect(
          page.getByRole('textbox', { name: 'Seguro cuota 7', exact: true }),
        ).toHaveValue('25.000');
        await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();

        // Restore original rate, add a second custom charge on edit + override row #10, save via PATCH, and reopen
        await editRateInput.click();
        await editRateInput.fill('20');
        await editRateInput.blur();

        await page.getByRole('button', { name: /Agregar cargo del banco/i }).click();
        await page.getByLabel('Nombre del cargo').fill('Gasto Admin');
        await page
          .getByRole('combobox')
          .filter({ hasText: /Elegir categoría/i })
          .click();
        const editPickerDialog = page.getByRole('dialog');
        await expect(editPickerDialog).toBeVisible();
        await editPickerDialog
          .getByRole('option', { name: /Seguros|Servicios/i })
          .first()
          .click();
        await page.getByRole('button', { name: /Se paga aparte/i }).click();
        const editChargeAmt = page.getByLabel('Monto por mes');
        await editChargeAmt.click();
        await editChargeAmt.fill('10000');
        await page.getByRole('button', { name: 'Agregar', exact: true }).click();

        const adminRow10 = page.getByRole('textbox', { name: 'Gasto Admin cuota 10', exact: true });
        await adminRow10.click();
        await adminRow10.fill('15000');
        await adminRow10.blur();
        await expect(page.getByText(/2 cambios a mano/i)).toBeVisible();

        const updateLoanResPromise = page.waitForResponse(
          (res) =>
            res.url().includes(`/api/loans/${createdLoan.id}/plan`) &&
            res.request().method() === 'PATCH' &&
            res.status() === 200,
        );
        await page.getByRole('button', { name: /Guardar cambios/i }).click();
        await updateLoanResPromise;
        await page.waitForURL((url) => url.pathname === `/loans/${createdLoan.id}`, {
          timeout: 15000,
        });

        await page.goto(`/loans/${createdLoan.id}/edit`);
        await expect(page.getByLabel('Nombre del préstamo')).toHaveValue(loanName, {
          timeout: 15000,
        });
        await expect(page.getByText(/2 cambios a mano/i)).toBeVisible();
        await expect(
          page.getByRole('textbox', { name: 'Seguro cuota 9', exact: true }),
        ).toHaveValue('40.000');
        await expect(
          page.getByRole('textbox', { name: 'Gasto Admin cuota 10', exact: true }),
        ).toHaveValue('15.000');
      }
      await assertNoHorizontalOverflow(page);

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(failedResponses).toEqual([]);
    } finally {
      for (const id of createdLoanIds) {
        await request.delete(`${API_BASE}/loans/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  });

  test('credit cards unified calculator, custom charges, overrides, and estimated correction', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(90000);
    const isMobile = testInfo.project.name.includes('mobile');
    await page.setViewportSize(
      isMobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    );
    const token = await login(page, request);
    const { consoleErrors, pageErrors, failedResponses } = attachErrorCollectors(page);
    const createdCardIds: string[] = [];

    try {
      const currenciesRes = await request.get(`${API_BASE}/currencies`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const currencies = (await currenciesRes.json()) as Array<{ id: string; code: string }>;
      const pyg = currencies.find((c) => c.code === 'PYG') ?? currencies[0];

      const cardRes = await request.post(`${API_BASE}/credit-cards`, {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          name: `QA Visa ${isMobile ? 'Mob' : 'Desk'} ${Date.now()}`,
          currencyId: pyg.id,
          nextClosingDate: '2027-01-18',
          nextDueDate: '2027-02-06',
          creditLimit: 10000000,
          openingMode: 'NEW',
          openingBalance: 0,
          counterpartType: 'CAPITAL_ADJUSTMENT',
          preexistingInstallments: [],
        },
      });
      expect(cardRes.status()).toBe(201);
      const cardData = (await cardRes.json()) as { card?: { id: string }; id?: string };
      const cardId = cardData.card?.id ?? cardData.id ?? '';
      expect(cardId).toBeTruthy();
      createdCardIds.push(cardId);

      await page.goto(`/credit-cards/${cardId}`);
      await expect(page.getByRole('button', { name: /Cuotas/i }).first()).toBeVisible({
        timeout: 15000,
      });
      await page.getByRole('button', { name: /^Cuotas \(/i }).click();

      // AC-10: Single button "Agregar compra en cuotas"
      await expect(page.getByRole('button', { name: /Cuotas ya existentes/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Nueva compra en cuotas/i })).toHaveCount(0);
      await page.getByRole('button', { name: /Agregar compra en cuotas/i }).click();
      await page.waitForURL(/\/credit-cards\/[^/]+\/installments\/new/);
      await expect(page.getByText(/Si ya pagaste el extracto anterior/i)).toHaveCount(0);

      await expect(page.getByLabel('¿Qué compraste?')).toBeVisible();
      await expect(page.getByText(/¿En qué extracto entra/i)).toBeVisible();
      await page.getByLabel('¿Qué compraste?').fill('Heladera QA');
      const cardPmt = page.getByLabel('Cuota mensual');
      await cardPmt.click();
      await cardPmt.fill('300000');

      // AC-13: Default 0% estimated plan for cards
      await expect(
        page
          .getByText(/Estimado/i)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();

      // Select purchase category if required in Compra nueva mode
      const purchaseCatPicker = page
        .getByRole('combobox')
        .filter({ hasText: /Elegir categoría/i })
        .first();
      if (await purchaseCatPicker.isVisible()) {
        await purchaseCatPicker.click();
        const catDialog = page.getByRole('dialog').last();
        await expect(catDialog).toBeVisible();
        await catDialog
          .getByRole('option', { name: /Supermercado|Servicios/i })
          .first()
          .click();
      }

      // Add custom charge on credit card plan (REQ-14)
      await page.getByRole('button', { name: /Agregar cargo del banco/i }).click();
      await page.getByLabel('Nombre del cargo').fill('Seguro Tarjeta');
      await page
        .getByRole('combobox')
        .filter({ hasText: /Elegir categoría/i })
        .last()
        .click();
      const pickerDialog = page.getByRole('dialog').last();
      await expect(pickerDialog).toBeVisible();
      await pickerDialog
        .getByRole('option', { name: /Seguros/i })
        .first()
        .click();
      await page.getByLabel('Monto por mes').fill('15000');
      await page.getByRole('button', { name: 'Agregar', exact: true }).click();

      // Override row 2 custom charge
      if (isMobile) {
        await page.getByRole('button', { name: /Plan \(6\)/i }).click();
        await page.getByRole('button', { name: /#2/ }).click();
        const rowSheet = page.getByRole('dialog', { name: /Editar cuota #2/i });
        await expect(rowSheet).toBeVisible();
        await rowSheet.getByLabel('Seguro Tarjeta cuota 2').fill('22000');
        await rowSheet.getByRole('button', { name: 'Guardar', exact: true }).click();
      } else {
        const cell2 = page.getByRole('textbox', { name: 'Seguro Tarjeta cuota 2', exact: true });
        await cell2.click();
        await cell2.fill('22000');
        await cell2.blur();
      }
      await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.screenshot({
        path: `${EVIDENCE_DIR}/card-${isMobile ? 'mobile' : 'desktop'}-calculator.png`,
        fullPage: true,
      });

      // Save card installment plan
      const createPlanResPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/credit-cards/${cardId}/installment-plans`) &&
          res.request().method() === 'POST' &&
          res.status() === 201,
      );
      await page.getByRole('button', { name: /Guardar compra/i }).click();
      const createPlanRes = await createPlanResPromise;
      const createdPlanBody = (await createPlanRes.json()) as {
        installmentPlans?: Array<{ id: string; description: string }>;
        id?: string;
      };
      const planId =
        createdPlanBody.installmentPlans?.find((p) => p.description === 'Heladera QA')?.id ??
        createdPlanBody.id ??
        '';
      expect(planId).toBeTruthy();

      // Open plan detail workspace and verify custom charge + override survived AND estimated plan can be corrected (AC-06, AC-11)
      await page.goto(`/credit-cards/${cardId}/installments/${planId}`);
      await expect(page.getByText('Heladera QA').first()).toBeVisible({ timeout: 15000 });
      if (isMobile) {
        await page.getByRole('button', { name: /Plan \(6\)/i }).click();
      }
      await expect(page.getByText(/1 cambio a mano/i)).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Correct rate on estimated card plan (REQ-20 / AC-11: capital changes, should NOT be blocked!)
      if (isMobile) {
        await page.getByRole('button', { name: /^Datos$/i }).click();
      }
      const detailRate = page.getByLabel('Tasa anual');
      await detailRate.click();
      await detailRate.fill('18');
      await detailRate.blur();

      const updatePlanResPromise = page.waitForResponse(
        (res) =>
          res.url().includes(`/api/credit-cards/${cardId}/installment-plans/${planId}`) &&
          res.request().method() === 'PATCH' &&
          res.status() === 200,
      );
      await page.getByRole('button', { name: /Guardar cambios/i }).click();
      await updatePlanResPromise;

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(failedResponses).toEqual([]);
    } finally {
      for (const id of createdCardIds) {
        await request.delete(`${API_BASE}/credit-cards/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  });

  test('quick transaction form uses unified installment rules without errors', async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(60000);
    const isMobile = testInfo.project.name.includes('mobile');
    await page.setViewportSize(
      isMobile ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    );
    await login(page, request);
    const { consoleErrors, pageErrors, failedResponses } = attachErrorCollectors(page);

    await page.goto('/transactions/new');
    await expect(page.getByText(/Gasto|Ingreso|Transferencia/i).first()).toBeVisible({
      timeout: 15000,
    });
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: `${EVIDENCE_DIR}/quick-tx-${isMobile ? 'mobile' : 'desktop'}.png`,
      fullPage: true,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
