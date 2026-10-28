import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { SheetData, SpreadsheetReader } from '../application/spreadsheet.port.js';

/** xlsx workbooks through ExcelJS (the library the original application used). */
@Injectable()
export class ExcelJsSpreadsheetReader implements SpreadsheetReader {
  async readFirstSheet(content: Buffer): Promise<SheetData | null> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(content as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) return null;
    const columnCount = worksheet.columnCount || 0;
    const rows: SheetData['rows'] = [];
    worksheet.eachRow((row, rowNumber) => {
      // As the original upload code read them: 1-based, up to the WORKSHEET's
      // column count, so empty trailing cells are null (not missing).
      const cells: unknown[] = [];
      const numFmts: Array<string | undefined> = [];
      for (let column = 1; column <= columnCount; column++) {
        const cell = row.getCell(column);
        cells.push(cell.value);
        numFmts.push(cell.numFmt || undefined);
      }
      rows.push({ rowNumber, cells, numFmts });
    });
    return { name: worksheet.name, columnCount, rows };
  }
}
