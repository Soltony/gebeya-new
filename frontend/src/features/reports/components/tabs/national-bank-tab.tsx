'use client';

import { useTranslations } from 'next-intl';
import { useNationalBankReport } from '../../hooks/use-reports';
import { sumOf } from '../../lib/format';
import { reportQuery } from '../../lib/report-filters';
import type { NationalBankRow, TableSort } from '../../types';
import { AgingBadge, IdCell, Money } from '../report-cells';
import { ReportTable, totalsLabel, type ReportColumn } from '../report-table';
import { tabPaging, tabSort, type ReportTabProps } from './tab-props';

const NATIONAL_BANK_ORDER: TableSort = { by: 'disbursementDate', dir: 'desc' };

type Amount =
  | 'personalLoan'
  | 'workingCapitalLoan'
  | 'buyNowPayLater'
  | 'revolvingCredit'
  | 'msmeLoans'
  | 'otherLoanType'
  | 'applicationAmount'
  | 'approvedAmount'
  | 'outstandingBalance';

/**
 * National Bank of Ethiopia regulatory return. Column labels follow the
 * regulator's template since the export is submitted as-is.
 */
export function NationalBankTab(props: ReportTabProps) {
  const t = useTranslations('reports.nationalBankTab');
  const result = useNationalBankReport(reportQuery(props.filters));
  const rows = result.data?.data;

  const text = (id: keyof NationalBankRow, header: string): ReportColumn<NationalBankRow> => ({
    id,
    header,
    cell: (r) => r[id],
    className: 'whitespace-nowrap',
  });
  const amount = (
    id: Amount,
    header: string,
    options: { sortKey?: string; blankWhenZero?: boolean } = {},
  ): ReportColumn<NationalBankRow> => ({
    id,
    header,
    align: 'right',
    sortKey: options.sortKey,
    // Facility-type columns leave the types a facility is not blank.
    cell: (r) => (options.blankWhenZero && !r[id] ? '' : <Money value={r[id]} />),
    footer: <Money value={sumOf(rows ?? [], (r) => r[id])} />,
  });

  const columns: ReportColumn<NationalBankRow>[] = [
    text('firstName', t('col.firstName')),
    text('middleName', t('col.middleName')),
    text('lastName', t('col.lastName')),
    text('gender', t('col.gender')),
    text('personalIncomeLevel', t('col.personalIncomeLevel')),
    text('nationalId', t('col.nationalId')),
    text('tin', t('col.tin')),
    text('otherIdNo', t('col.otherIdNo')),
    text('region', t('col.region')),
    text('zone', t('col.zone')),
    text('subCity', t('col.subCity')),
    text('woreda', t('col.woreda')),
    text('kebele', t('col.kebele')),
    text('houseNo', t('col.houseNo')),
    { ...text('phoneNo', t('col.phoneNo')), className: 'whitespace-nowrap font-mono text-xs' },
    amount('personalLoan', t('col.personalLoan'), { blankWhenZero: true }),
    amount('workingCapitalLoan', t('col.workingCapitalLoan'), { blankWhenZero: true }),
    amount('buyNowPayLater', t('col.buyNowPayLater'), { blankWhenZero: true }),
    amount('revolvingCredit', t('col.revolvingCredit'), { blankWhenZero: true }),
    amount('msmeLoans', t('col.msmeLoans'), { blankWhenZero: true }),
    amount('otherLoanType', t('col.otherLoanType'), { blankWhenZero: true }),
    amount('applicationAmount', t('col.applicationAmount'), { sortKey: 'applicationAmount' }),
    text('purposeOfLoan', t('col.purposeOfLoan')),
    {
      id: 'loanAccountRefNo',
      header: t('loanAccountRefNo'),
      sortKey: 'loanAccountRefNo',
      cell: (r) => <IdCell id={r.loanAccountRefNo} />,
    },
    amount('approvedAmount', t('col.approvedAmount'), { sortKey: 'approvedAmount' }),
    { ...text('disbursementDate', t('col.disbursementDate')), sortKey: 'disbursementDate' },
    text('repaymentFrequency', t('col.repaymentFrequency')),
    {
      id: 'durationDays',
      header: t('durationDays'),
      align: 'right',
      cell: (r) => <span className="tabular-nums">{r.durationDays}</span>,
    },
    amount('outstandingBalance', t('col.outstandingBalance')),
    text('settlementDate', t('col.settlementDate')),
    {
      id: 'loanClassification',
      header: t('loanStatus'),
      cell: (r) => <AgingBadge classification={r.loanClassification} />,
    },
    {
      id: 'loanCycle',
      header: t('loanCycle'),
      align: 'right',
      cell: (r) => <span className="tabular-nums">{r.loanCycle}</span>,
    },
    text('interestRate', t('col.interestRate')),
    text('serviceCharge', t('col.serviceCharge')),
    text('creditScore', t('col.creditScore')),
  ];

  return (
    <ReportTable
      caption={t('nationalBankReporting')}
      columns={columns}
      rows={rows}
      rowKey={(r, i) => r.loanAccountRefNo || String(i)}
      isLoading={result.isLoading}
      isFetching={result.isFetching}
      error={result.error}
      onRetry={() => void result.refetch()}
      {...tabSort(props, NATIONAL_BANK_ORDER)}
      paging={tabPaging(result.data, props)}
      footerLabel={totalsLabel(result.data)}
    />
  );
}
