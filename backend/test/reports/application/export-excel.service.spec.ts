import * as ExcelJS from 'exceljs';
import { ExportExcelService } from '@/reports/application/export-excel.service';
import {
  ExcelTransactionRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';

describe('ExportExcelService', () => {
  let service: ExportExcelService;
  let reportsQueryMock: jest.Mocked<Pick<ReportsQueryPort, 'findTransactionsForExcelExport'>>;

  beforeEach(() => {
    reportsQueryMock = {
      findTransactionsForExcelExport: jest.fn(),
    };

    service = new ExportExcelService(reportsQueryMock as unknown as ReportsQueryPort);
  });

  it('generates a readable XLSX workbook with bold headers and classified Ingreso, Gasto, and Transferencia rows', async () => {
    const txs: ExcelTransactionRecord[] = [
      {
        id: 'tx-1',
        accountingDate: '2026-06-01',
        description: 'Cobro de sueldo',
        entries: [
          {
            amount: 500000,
            account: { name: 'Banco Itaú', type: 'ASSET', currencyCode: 'PYG' },
          },
          {
            amount: 500000,
            account: { name: 'Salario', type: 'INCOME', currencyCode: 'PYG' },
          },
        ],
      },
      {
        id: 'tx-2',
        accountingDate: '2026-06-05',
        description: 'Compra supermercado',
        entries: [
          {
            amount: 120.5,
            account: { name: 'Supermercado', type: 'EXPENSE', currencyCode: 'USD' },
          },
          {
            amount: 120.5,
            account: { name: 'Tarjeta Visa', type: 'LIABILITY', currencyCode: 'USD' },
          },
        ],
      },
      {
        id: 'tx-3',
        accountingDate: '2026-06-10',
        description: 'Traspaso a caja',
        entries: [
          {
            amount: 3000,
            account: { name: 'Caja Chica', type: 'ASSET', currencyCode: null },
          },
          {
            amount: 3000,
            account: { name: 'Banco Nación', type: 'ASSET', currencyCode: null },
          },
        ],
      },
    ];

    reportsQueryMock.findTransactionsForExcelExport.mockResolvedValue(txs);

    const buffer = await service.execute('user-1');
    expect(reportsQueryMock.findTransactionsForExcelExport).toHaveBeenCalledWith('user-1');
    expect(Buffer.isBuffer(buffer) || buffer instanceof Uint8Array).toBe(true);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const sheet = workbook.getWorksheet('Registros');
    expect(sheet).toBeDefined();

    const headerValues = sheet!.getRow(1).values as Array<string | undefined>;
    expect(headerValues.slice(1)).toEqual([
      'Fecha',
      'Cuenta',
      'Categoría',
      'Subcategorías',
      'Nota',
      'PYG',
      'Ingreso/Gasto',
      'Descripción',
      'Importe',
      'Moneda',
    ]);
    expect(sheet!.getRow(1).font?.bold).toBe(true);

    // Row 2: INCOME
    expect((sheet!.getRow(2).values as unknown[]).slice(1)).toEqual([
      '2026-06-01',
      'Banco Itaú',
      'Salario',
      '',
      'Cobro de sueldo',
      'Sí',
      'Ingreso',
      'Cobro de sueldo',
      500000,
      'PYG',
    ]);

    // Row 3: EXPENSE against LIABILITY
    expect((sheet!.getRow(3).values as unknown[]).slice(1)).toEqual([
      '2026-06-05',
      'Tarjeta Visa',
      'Supermercado',
      '',
      'Compra supermercado',
      'Sí',
      'Gasto',
      'Compra supermercado',
      120.5,
      'USD',
    ]);

    // Row 4: Transferencia with fallback ARS currency
    expect((sheet!.getRow(4).values as unknown[]).slice(1)).toEqual([
      '2026-06-10',
      'Caja Chica',
      '',
      '',
      'Traspaso a caja',
      'No',
      'Transferencia',
      'Traspaso a caja',
      3000,
      'ARS',
    ]);
  });

  it('produces a header-only workbook when user has no transactions', async () => {
    reportsQueryMock.findTransactionsForExcelExport.mockResolvedValue([]);

    const buffer = await service.execute('user-empty');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const sheet = workbook.getWorksheet('Registros');
    expect(sheet).toBeDefined();
    expect(sheet!.rowCount).toBe(1);
  });
});
