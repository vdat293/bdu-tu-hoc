import { describe, expect, it } from 'vitest';
import {
  applyFormatToAllRuns,
  applyFormatToRange,
  clearCustomRunFormatting,
  hasInlineRichFormatting,
  inspectSelectionFormat,
  normalizeRuns,
  resolveBaseStyleForRole,
  runsToPlainText,
  splitRunsAtOffset,
  updateRunsWithPlainTextDiff
} from '../../frontend/src/features/wordfmt/rich-runs.js';

describe('rich-runs deterministic run-tree engine', () => {
  it('merges adjacent identical runs and strips empty runs', () => {
    const merged = normalizeRuns([
      { text: 'Xin ' },
      { text: 'chào ' },
      { text: '' },
      { text: 'BDU', bold: true },
      { text: '!', bold: true }
    ]);
    expect(merged).toEqual([
      { text: 'Xin chào ' },
      { text: 'BDU!', bold: true }
    ]);
    expect(runsToPlainText(merged)).toBe('Xin chào BDU!');
    expect(hasInlineRichFormatting(merged)).toBe(true);
  });

  it('applies inline formatting strictly to a highlighted range and handles overlapping ranges', () => {
    const base = [{ text: 'Hệ thống phòng họp thông minh' }];
    const step1 = applyFormatToRange(base, 9, 18, { bold: true, fontFamily: 'Arial' });
    expect(step1).toEqual([
      { text: 'Hệ thống ' },
      { text: 'phòng họp', bold: true, fontFamily: 'Arial' },
      { text: ' thông minh' }
    ]);

    // Overlapping second range partially inside first range
    const step2 = applyFormatToRange(step1, 15, 24, { italic: true, color: 'DC2626', fontSizePt: 15 });
    expect(runsToPlainText(step2)).toBe('Hệ thống phòng họp thông minh');
    expect(step2).toEqual([
      { text: 'Hệ thống ' },
      { text: 'phòng ', bold: true, fontFamily: 'Arial' },
      { text: 'họp', bold: true, fontFamily: 'Arial', italic: true, color: 'DC2626', fontSizePt: 15 },
      { text: ' thông', italic: true, color: 'DC2626', fontSizePt: 15 },
      { text: ' minh' }
    ]);

    // Toggling bold off across the whole string merges identically styled neighbors
    const cleared = clearCustomRunFormatting(step2);
    expect(cleared).toEqual([{ text: 'Hệ thống phòng họp thông minh' }]);
    expect(hasInlineRichFormatting(cleared)).toBe(false);
  });

  it('inspects active formatting and detects mixed fonts/sizes cleanly', () => {
    const baseStyle = resolveBaseStyleForRole('body', {}, null);
    const runs = [
      { text: 'Bình thường ' },
      { text: 'Arial16', fontFamily: 'Arial', fontSizePt: 16, bold: true }
    ];

    const insideStyled = inspectSelectionFormat(runs, 12, 19, baseStyle);
    expect(insideStyled.fontFamily).toBe('Arial');
    expect(insideStyled.mixedFont).toBe(false);
    expect(insideStyled.fontSizePt).toBe(16);
    expect(insideStyled.mixedSize).toBe(false);
    expect(insideStyled.bold).toBe(true);

    const acrossBoth = inspectSelectionFormat(runs, 0, 19, baseStyle);
    expect(acrossBoth.mixedFont).toBe(true);
    expect(acrossBoth.fontFamily).toBe('');
    expect(acrossBoth.mixedSize).toBe(true);
    expect(acrossBoth.fontSizePt).toBeNull();
    expect(acrossBoth.bold).toBe(false);
  });

  it('splits runs at Enter offset preserving inline styles on both halves', () => {
    const runs = [
      { text: 'Đầu ' },
      { text: 'giữa đậm', bold: true },
      { text: ' cuối' }
    ];
    const { beforeRuns, afterRuns } = splitRunsAtOffset(runs, 8);
    expect(beforeRuns).toEqual([
      { text: 'Đầu ' },
      { text: 'giữa', bold: true }
    ]);
    expect(afterRuns).toEqual([
      { text: ' đậm', bold: true },
      { text: ' cuối' }
    ]);
  });

  it('preserves formatting on untouched spans during plain-text typing diffs', () => {
    const runs = [
      { text: 'Mục tiêu: ' },
      { text: 'quan trọng', bold: true, color: 'DC2626' },
      { text: ' nhất.' }
    ];
    const edited = updateRunsWithPlainTextDiff(runs, 'Mục tiêu chính: quan trọng nhất.');
    expect(edited).toEqual([
      { text: 'Mục tiêu chính: ' },
      { text: 'quan trọng', bold: true, color: 'DC2626' },
      { text: ' nhất.' }
    ]);

    const strippedBold = applyFormatToAllRuns(edited, { bold: undefined });
    expect(strippedBold).toEqual([
      { text: 'Mục tiêu chính: ' },
      { text: 'quan trọng', color: 'DC2626' },
      { text: ' nhất.' }
    ]);
  });

  it('resolves typography cascade: BDU defaults -> defaultFont -> role group -> paragraph override', () => {
    const style = resolveBaseStyleForRole(
      'heading2',
      { defaultFont: 'Calibri', heading2: { fontSizePt: 15, italic: true } },
      { bold: false, align: 'center' }
    );
    expect(style.fontFamily).toBe('Calibri');
    expect(style.fontSizePt).toBe(15);
    expect(style.italic).toBe(true);
    expect(style.bold).toBe(false);
    expect(style.align).toBe('center');
  });
});
