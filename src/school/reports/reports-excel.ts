import ExcelJS from 'exceljs';
import type { QuestionBankReportResponse } from './reports.types.js';

interface SheetColumn<T> {
  header: string;
  width?: number;
  numFmt?: string;
  align?: 'left' | 'right' | 'center';
  value: (row: T, index: number) => string | number;
  totalValue?: string | number;
}

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};

const ZEBRA_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD0D5DD' } },
  bottom: { style: 'thin', color: { argb: 'FFD0D5DD' } },
  left: { style: 'thin', color: { argb: 'FFD0D5DD' } },
  right: { style: 'thin', color: { argb: 'FFD0D5DD' } },
};

function filterSummaryText(report: QuestionBankReportResponse): string {
  const parts: string[] = [];
  if (report.filters.mediumName) {
    parts.push(`Medium: ${report.filters.mediumName}`);
  }
  if (report.filters.standardName) {
    parts.push(`Standard: ${report.filters.standardName}`);
  }
  if (report.filters.subjectName) {
    parts.push(`Subject: ${report.filters.subjectName}`);
  }
  if (report.filters.chapterName) {
    parts.push(`Chapter: ${report.filters.chapterName}`);
  }
  if (report.filters.language) {
    parts.push(
      `Language: ${report.filters.language === 'gu' ? 'Gujarati' : 'English'}`,
    );
  }
  if (!report.filters.includeEmpty) {
    parts.push('Non-zero only');
  }

  return parts.length > 0 ? parts.join('  |  ') : 'All Syllabus & Languages';
}

function addBanner(
  sheet: ExcelJS.Worksheet,
  report: QuestionBankReportResponse,
  title: string,
  colCount: number,
): void {
  const lastCol = Math.max(2, colCount);
  const schoolLine = report.school.city
    ? `${report.school.name} (${report.school.city})`
    : report.school.name;

  sheet.mergeCells(1, 1, 1, lastCol);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = `${schoolLine} — ${title}`;
  titleCell.font = { bold: true, size: 13, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle' };
  sheet.getRow(1).height = 24;

  sheet.mergeCells(2, 1, 2, lastCol);
  const subCell = sheet.getCell(2, 1);
  subCell.value = `Generated: ${report.school.generatedAt.slice(0, 10)}  |  Filters: ${filterSummaryText(report)}`;
  subCell.font = { size: 10, color: { argb: 'FF475467' } };
  sheet.getRow(2).height = 18;
  sheet.addRow([]);
}

function writeTableSheet<T>(
  workbook: ExcelJS.Workbook,
  report: QuestionBankReportResponse,
  sheetName: string,
  title: string,
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
): void {
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  addBanner(sheet, report, title, columns.length);

  const headerRow = sheet.addRow(columns.map((c) => c.header));
  headerRow.height = 22;
  headerRow.eachCell((cell, colIdx) => {
    const col = columns[colIdx - 1];
    cell.fill = HEADER_FILL;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.alignment = {
      horizontal: col.align ?? 'left',
      vertical: 'middle',
    };
    cell.border = THIN_BORDER;
  });

  rows.forEach((row, index) => {
    const dataRow = sheet.addRow(columns.map((c) => c.value(row, index)));
    dataRow.height = 19;
    dataRow.eachCell((cell, colIdx) => {
      const col = columns[colIdx - 1];
      if (index % 2 === 1) {
        cell.fill = ZEBRA_FILL;
      }
      if (col.numFmt) {
        cell.numFmt = col.numFmt;
      }
      cell.alignment = {
        horizontal: col.align ?? 'left',
        vertical: 'middle',
      };
      cell.border = THIN_BORDER;
    });
  });

  const hasTotals = columns.some((c) => c.totalValue !== undefined);
  if (hasTotals) {
    const totalRow = sheet.addRow(columns.map((c) => c.totalValue ?? ''));
    totalRow.height = 21;
    totalRow.eachCell((cell, colIdx) => {
      const col = columns[colIdx - 1];
      cell.fill = TOTAL_FILL;
      cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
      if (col.numFmt) {
        cell.numFmt = col.numFmt;
      }
      cell.alignment = {
        horizontal: col.align ?? 'left',
        vertical: 'middle',
      };
      cell.border = THIN_BORDER;
    });
  }

  columns.forEach((col, index) => {
    let maxLen = col.header.length;
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const raw = String(col.value(rows[rIdx], rIdx));
      if (raw.length > maxLen) {
        maxLen = raw.length;
      }
    }
    sheet.getColumn(index + 1).width =
      col.width ?? Math.min(44, Math.max(12, maxLen + 4));
  });
}

function pctFraction(sharePct: number): number {
  return Math.round(sharePct * 10) / 1000;
}

export async function buildQuestionBankReportWorkbook(
  report: QuestionBankReportResponse,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'PaperGenerator';
  workbook.created = new Date();

  const summary = report.summary;
  const overviewSheet = workbook.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  addBanner(overviewSheet, report, 'Question Bank Summary Report', 4);

  const overviewHeader = overviewSheet.addRow([
    'Metric',
    'Count',
    'Share / Notes',
    'Category',
  ]);
  overviewHeader.height = 22;
  overviewHeader.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.border = THIN_BORDER;
  });

  const activePct =
    summary.total > 0
      ? `${((summary.active / summary.total) * 100).toFixed(1)}%`
      : '0.0%';
  const inactivePct =
    summary.total > 0
      ? `${((summary.inactive / summary.total) * 100).toFixed(1)}%`
      : '0.0%';

  const overviewRows: Array<[string, number, string, string]> = [
    [
      'Total Questions (Non-deleted)',
      summary.total,
      '100.0%',
      'Question Status',
    ],
    ['Active Questions', summary.active, activePct, 'Question Status'],
    ['Inactive Questions', summary.inactive, inactivePct, 'Question Status'],
    [
      'Deleted Questions',
      summary.deleted,
      'Excluded from totals',
      'Question Status',
    ],
    ['English Questions', summary.englishCount, 'EN', 'Language'],
    ['Gujarati Questions', summary.gujaratiCount, 'GU', 'Language'],
    ['Manual Questions', summary.manualCount, 'Manual entry', 'Source'],
    ['AI Generated Questions', summary.aiGeneratedCount, 'AI studio', 'Source'],
    ['Mediums', summary.mediumCount, 'In scope', 'Curriculum'],
    ['Standards', summary.standardCount, 'In scope', 'Curriculum'],
    ['Subjects', summary.subjectCount, 'In scope', 'Curriculum'],
    [
      'Chapters',
      summary.chapterCount,
      `${summary.emptyChapterCount} with 0 questions`,
      'Curriculum',
    ],
    ['Topics', summary.topicCount, 'In scope', 'Curriculum'],
  ];

  overviewRows.forEach((values, index) => {
    const r = overviewSheet.addRow(values);
    r.height = 19;
    r.eachCell((cell, colIdx) => {
      if (index % 2 === 1) {
        cell.fill = ZEBRA_FILL;
      }
      if (colIdx === 2) {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { vertical: 'middle' };
      }
      cell.border = THIN_BORDER;
    });
  });

  overviewSheet.getColumn(1).width = 32;
  overviewSheet.getColumn(2).width = 14;
  overviewSheet.getColumn(3).width = 24;
  overviewSheet.getColumn(4).width = 18;

  writeTableSheet(
    workbook,
    report,
    'Medium Wise',
    'Medium-wise Question Count',
    report.byMedium,
    [
      { header: '#', width: 6, align: 'center', value: (_, i) => i + 1 },
      { header: 'Medium', value: (r) => r.mediumName, totalValue: 'TOTAL' },
      {
        header: 'Active',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.active,
        totalValue: report.byMedium.reduce((s, r) => s + r.active, 0),
      },
      {
        header: 'Inactive',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.inactive,
        totalValue: report.byMedium.reduce((s, r) => s + r.inactive, 0),
      },
      {
        header: 'Total',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.total,
        totalValue: summary.total,
      },
      {
        header: 'English',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.englishCount,
        totalValue: report.byMedium.reduce((s, r) => s + r.englishCount, 0),
      },
      {
        header: 'Gujarati',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.gujaratiCount,
        totalValue: report.byMedium.reduce((s, r) => s + r.gujaratiCount, 0),
      },
      {
        header: 'Share %',
        numFmt: '0.0%',
        align: 'right',
        value: (r) => pctFraction(r.sharePct),
        totalValue: summary.total > 0 ? 1 : 0,
      },
    ],
  );

  writeTableSheet(
    workbook,
    report,
    'Standard Wise',
    'Standard-wise Question Count',
    report.byStandard,
    [
      { header: '#', width: 6, align: 'center', value: (_, i) => i + 1 },
      { header: 'Medium', value: (r) => r.mediumName },
      { header: 'Standard', value: (r) => r.standardName, totalValue: 'TOTAL' },
      {
        header: 'Active',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.active,
        totalValue: report.byStandard.reduce((s, r) => s + r.active, 0),
      },
      {
        header: 'Inactive',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.inactive,
        totalValue: report.byStandard.reduce((s, r) => s + r.inactive, 0),
      },
      {
        header: 'Total',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.total,
        totalValue: summary.total,
      },
      {
        header: 'Share %',
        numFmt: '0.0%',
        align: 'right',
        value: (r) => pctFraction(r.sharePct),
        totalValue: summary.total > 0 ? 1 : 0,
      },
    ],
  );

  writeTableSheet(
    workbook,
    report,
    'Subject Wise',
    'Subject-wise Question Count',
    report.bySubject,
    [
      { header: '#', width: 6, align: 'center', value: (_, i) => i + 1 },
      { header: 'Medium', value: (r) => r.mediumName },
      { header: 'Standard', value: (r) => r.standardName },
      { header: 'Subject', value: (r) => r.subjectName, totalValue: 'TOTAL' },
      {
        header: 'Chapters',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.chapterCount,
        totalValue: report.bySubject.reduce((s, r) => s + r.chapterCount, 0),
      },
      {
        header: 'Empty Ch.',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.emptyChapterCount,
        totalValue: report.bySubject.reduce(
          (s, r) => s + r.emptyChapterCount,
          0,
        ),
      },
      {
        header: 'Active',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.active,
        totalValue: report.bySubject.reduce((s, r) => s + r.active, 0),
      },
      {
        header: 'Inactive',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.inactive,
        totalValue: report.bySubject.reduce((s, r) => s + r.inactive, 0),
      },
      {
        header: 'Total',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.total,
        totalValue: summary.total,
      },
      {
        header: 'Share %',
        numFmt: '0.0%',
        align: 'right',
        value: (r) => pctFraction(r.sharePct),
        totalValue: summary.total > 0 ? 1 : 0,
      },
    ],
  );

  writeTableSheet(
    workbook,
    report,
    'Chapter Wise',
    'Chapter-wise Question Count',
    report.byChapter,
    [
      { header: '#', width: 6, align: 'center', value: (_, i) => i + 1 },
      { header: 'Medium', value: (r) => r.mediumName },
      { header: 'Standard', value: (r) => r.standardName },
      { header: 'Subject', value: (r) => r.subjectName },
      { header: 'Chapter', value: (r) => r.chapterName, totalValue: 'TOTAL' },
      {
        header: 'Type',
        width: 10,
        align: 'center',
        value: (r) => r.referenceType.toUpperCase(),
      },
      {
        header: 'Active',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.active,
        totalValue: report.byChapter.reduce((s, r) => s + r.active, 0),
      },
      {
        header: 'Inactive',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.inactive,
        totalValue: report.byChapter.reduce((s, r) => s + r.inactive, 0),
      },
      {
        header: 'Total',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.total,
        totalValue: summary.total,
      },
      {
        header: 'Share %',
        numFmt: '0.0%',
        align: 'right',
        value: (r) => pctFraction(r.sharePct),
        totalValue: summary.total > 0 ? 1 : 0,
      },
    ],
  );

  writeTableSheet(
    workbook,
    report,
    'Topic Wise',
    'Topic-wise Question Count',
    report.byTopic,
    [
      { header: '#', width: 6, align: 'center', value: (_, i) => i + 1 },
      { header: 'Medium', value: (r) => r.mediumName },
      { header: 'Standard', value: (r) => r.standardName },
      { header: 'Subject', value: (r) => r.subjectName },
      { header: 'Chapter', value: (r) => r.chapterName },
      { header: 'Topic', value: (r) => r.topicName, totalValue: 'TOTAL' },
      {
        header: 'Active',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.active,
        totalValue: report.byTopic.reduce((s, r) => s + r.active, 0),
      },
      {
        header: 'Inactive',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.inactive,
        totalValue: report.byTopic.reduce((s, r) => s + r.inactive, 0),
      },
      {
        header: 'Total',
        numFmt: '#,##0',
        align: 'right',
        value: (r) => r.total,
        totalValue: summary.total,
      },
      {
        header: 'Share %',
        numFmt: '0.0%',
        align: 'right',
        value: (r) => pctFraction(r.sharePct),
        totalValue: summary.total > 0 ? 1 : 0,
      },
    ],
  );

  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw);
}
