import { saveAs } from 'file-saver';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { periodParams, type ReportFilters } from './report-filters';

/**
 * Downloads the Excel workbook the server builds for the filters: the given
 * sheets (one tab, in its order and status filter) or every report.
 */
export async function downloadWorkbook(
  filters: ReportFilters,
  sheets: string[] | undefined,
  failedMessage: string,
): Promise<void> {
  const query: Record<string, string> = {
    providerId: filters.providerId,
    ...periodParams(filters),
  };
  if (filters.search) query.search = filters.search;
  if (sheets) {
    query.sheets = sheets.join(',');
    if (filters.status) query.status = filters.status;
    if (filters.sort) {
      query.sortBy = filters.sort.by;
      query.sortDir = filters.sort.dir;
    }
  }

  const response = await bffFetch(`/api/reports/export?${new URLSearchParams(query)}`);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || failedMessage);
  }
  const filename =
    /filename="([^"]+)"/i.exec(response.headers.get('content-disposition') ?? '')?.[1] ??
    'LoanFlow_Report.xlsx';
  saveAs(await response.blob(), filename);
}
