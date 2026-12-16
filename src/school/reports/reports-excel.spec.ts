import ExcelJS from 'exceljs';
import { buildQuestionBankReportWorkbook } from './reports-excel.js';
import type { QuestionBankReportResponse } from './reports.types.js';

describe('buildQuestionBankReportWorkbook', () => {
  it('builds a styled 6-sheet Excel workbook matching the report totals', async () => {
    const sample: QuestionBankReportResponse = {
      school: {
        name: 'Sardar Patel Vidyalaya',
        city: 'Rajkot',
        generatedAt: '2026-12-02T12:00:00.000Z',
      },
      filters: {
        mediumId: null,
        mediumName: null,
        standardId: null,
        standardName: null,
        subjectId: null,
        subjectName: null,
        chapterId: null,
        chapterName: null,
        language: null,
        includeEmpty: true,
      },
      summary: {
        total: 12,
        active: 9,
        inactive: 3,
        deleted: 1,
        englishCount: 8,
        gujaratiCount: 4,
        manualCount: 7,
        aiGeneratedCount: 5,
        mediumCount: 2,
        standardCount: 2,
        subjectCount: 2,
        chapterCount: 3,
        emptyChapterCount: 1,
        topicCount: 2,
      },
      byMedium: [
        {
          mediumId: 'm1',
          mediumName: 'English',
          total: 8,
          active: 6,
          inactive: 2,
          englishCount: 8,
          gujaratiCount: 0,
          sharePct: 66.7,
        },
        {
          mediumId: 'm2',
          mediumName: 'Gujarati',
          total: 4,
          active: 3,
          inactive: 1,
          englishCount: 0,
          gujaratiCount: 4,
          sharePct: 33.3,
        },
      ],
      byStandard: [
        {
          standardId: 's1',
          standardName: 'Std 11',
          mediumId: 'm1',
          mediumName: 'English',
          order: 1,
          total: 8,
          active: 6,
          inactive: 2,
          sharePct: 66.7,
        },
        {
          standardId: 's2',
          standardName: 'Std 12',
          mediumId: 'm2',
          mediumName: 'Gujarati',
          order: 1,
          total: 4,
          active: 3,
          inactive: 1,
          sharePct: 33.3,
        },
      ],
      bySubject: [
        {
          subjectId: 'sub1',
          subjectName: 'Physics',
          standardId: 's1',
          standardName: 'Std 11',
          mediumId: 'm1',
          mediumName: 'English',
          order: 1,
          total: 8,
          active: 6,
          inactive: 2,
          chapterCount: 2,
          emptyChapterCount: 1,
          sharePct: 66.7,
        },
      ],
      byChapter: [
        {
          chapterId: 'ch1',
          chapterName: 'Laws of Motion',
          referenceType: 'ncert',
          subjectId: 'sub1',
          subjectName: 'Physics',
          standardId: 's1',
          standardName: 'Std 11',
          mediumId: 'm1',
          mediumName: 'English',
          order: 1,
          total: 8,
          active: 6,
          inactive: 2,
          unassignedTopicCount: 2,
          sharePct: 66.7,
        },
      ],
      byTopic: [
        {
          topicId: 't1',
          topicName: 'Newton First Law',
          chapterId: 'ch1',
          chapterName: 'Laws of Motion',
          subjectId: 'sub1',
          subjectName: 'Physics',
          standardId: 's1',
          standardName: 'Std 11',
          mediumId: 'm1',
          mediumName: 'English',
          order: 1,
          isUnassigned: false,
          total: 6,
          active: 5,
          inactive: 1,
          sharePct: 50,
        },
        {
          topicId: null,
          topicName: 'General / Unassigned Topic',
          chapterId: 'ch1',
          chapterName: 'Laws of Motion',
          subjectId: 'sub1',
          subjectName: 'Physics',
          standardId: 's1',
          standardName: 'Std 11',
          mediumId: 'm1',
          mediumName: 'English',
          order: 9999,
          isUnassigned: true,
          total: 2,
          active: 1,
          inactive: 1,
          sharePct: 16.7,
        },
      ],
    };

    const buffer = await buildQuestionBankReportWorkbook(sample);
    const parsed = new ExcelJS.Workbook();
    await parsed.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(parsed.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'Medium Wise',
      'Standard Wise',
      'Subject Wise',
      'Chapter Wise',
      'Topic Wise',
    ]);

    const mediumSheet = parsed.getWorksheet('Medium Wise');
    expect(mediumSheet?.getRow(5).getCell(2).value).toBe('English');
    expect(mediumSheet?.getRow(5).getCell(5).value).toBe(8);
    expect(mediumSheet?.getRow(7).getCell(2).value).toBe('TOTAL');
    expect(mediumSheet?.getRow(7).getCell(5).value).toBe(12);
  });
});
