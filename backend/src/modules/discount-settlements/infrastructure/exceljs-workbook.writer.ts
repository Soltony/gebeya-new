import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { SheetSpec, WorkbookFile, WorkbookWriter } from '../application/settlement.ports.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MONEY = '#,##0.00';

/** Text that a spreadsheet would run as a formula is written as text (as the reports export does). */
function sanitize(value: unknown): unknown {
  return typeof value === 'string' && ['=', '+', '-', '@'].some((c) => value.startsWith(c))
    ? `'${value}`
    : value;
}

/** Writes the settlement workbooks: optional heading lines, a bold header row, money formatted. */
@Injectable()
export class ExcelJsWorkbookWriter implements WorkbookWriter {
  async write(filename: string, sheets: SheetSpec<unknown>[]): Promise<WorkbookFile> {
    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();
    for (const sheet of sheets) {
      const worksheet = workbook.addWorksheet(sheet.name);
      worksheet.columns = sheet.columns.map((column) => ({
        width: column.width ?? Math.min(40, Math.max(12, column.header.length + 2)),
      }));

      for (const [label, value] of sheet.heading ?? []) {
        const row = worksheet.addRow([label, sanitize(value)]);
        row.getCell(1).font = { bold: true };
        if (typeof value === 'number') row.getCell(2).numFmt = MONEY;
      }
      if (sheet.heading?.length) worksheet.addRow([]);

      const header = worksheet.addRow(sheet.columns.map((column) => column.header));
      header.font = { bold: true };
      worksheet.views = [{ state: 'frozen', ySplit: header.number }];

      const moneyColumns = sheet.columns.flatMap((column, i) => (column.money ? [i + 1] : []));
      const addRow = (values: unknown[], bold = false) => {
        const row = worksheet.addRow(values.map(sanitize));
        for (const index of moneyColumns) row.getCell(index).numFmt = MONEY;
        if (bold) row.font = { bold: true };
      };
      for (const row of sheet.rows) addRow(sheet.columns.map((column) => column.value(row)));
      if (sheet.footer)
        addRow(
          sheet.columns.map((column) => sheet.footer?.[column.header] ?? ''),
          true,
        );
    }
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return {
      filename,
      contentType: XLSX,
      content: buffer.toString('base64'),
      size: buffer.length,
    };
  }
}
