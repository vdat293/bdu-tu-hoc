import assert from 'node:assert/strict';
import { AcademicRankingInternals } from '../backend/src/services/academic-ranking.service.js';
import { BduIdentityInternals } from '../backend/src/services/bdu-identity.service.js';
import { millisecondsUntilNextRun } from '../backend/src/services/ranking-scheduler.service.js';

const students = [
  { mssv: '23000001', khoa_hoc: 26, ma_lop: '26TH01', ma_khoa: 'TH', ma_vien: 'TH-DT', gpa_tich_luy_he_4: 3.5, tin_chi_dat_tich_luy: 60 },
  { mssv: '23000002', khoa_hoc: 26, ma_lop: '26TH01', ma_khoa: 'TH', ma_vien: 'TH-DT', gpa_tich_luy_he_4: 3.5, tin_chi_dat_tich_luy: 55 },
  { mssv: '23000003', khoa_hoc: 26, ma_lop: '26TH02', ma_khoa: 'TH', ma_vien: 'TH-DT', gpa_tich_luy_he_4: 3.0, tin_chi_dat_tich_luy: 60 }
];

const ranked = AcademicRankingInternals.rankAllStudents(students);
assert.equal(ranked[0].xep_hang.gpa_tich_luy.truong.hang, 1);
assert.equal(ranked[1].xep_hang.gpa_tich_luy.truong.hang, 1);
assert.equal(ranked[2].xep_hang.gpa_tich_luy.truong.hang, 2);
assert.equal(ranked[1].xep_hang.tin_chi_tich_luy.lop.hang, 2);
assert.equal(ranked[2].xep_hang.tin_chi_tich_luy.truong.tong_sinh_vien, 3);
assert.equal(ranked[2].xep_hang.gpa_tich_luy.khoa.hang, 2);
assert.equal(ranked[0].xep_hang.tong_hop.truong.hang, 1);
assert.equal(ranked[1].xep_hang.tong_hop.truong.hang, 2);
assert.equal(ranked[2].xep_hang.tong_hop.truong.hang, 3);
assert.equal('gia_tri' in ranked[0].xep_hang.tong_hop.truong, false);
assert.equal('diem_xep_hang_tong' in ranked[0], false);
assert.equal(AcademicRankingInternals.cohortFromMssv('24050001'), 27);

const bestInClass = AcademicRankingInternals.chooseHighlightedRanking({
  lop: { hang: 1, tong_sinh_vien: 40, gia_tri: 3.5 },
  vien: { hang: 20, tong_sinh_vien: 400, gia_tri: 3.5 },
  truong: { hang: 400, tong_sinh_vien: 1800, gia_tri: 3.5 }
});
assert.equal(bestInClass.scope, 'lop');
assert.equal(bestInClass.hang, 1);

const bestAtSchool = AcademicRankingInternals.chooseHighlightedRanking({
  lop: { hang: 1, tong_sinh_vien: 40, gia_tri: 3.8 },
  vien: { hang: 1, tong_sinh_vien: 400, gia_tri: 3.8 },
  truong: { hang: 3, tong_sinh_vien: 1800, gia_tri: 3.8 }
});
assert.equal(bestAtSchool.scope, 'truong');
assert.equal(bestAtSchool.hang, 3);

const leaderboard = AcademicRankingInternals.buildLeaderboard([
  { mssv: '24050001', full_name: 'Bạn', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '3.42', cumulative_earned_credits: '82' },
  { mssv: '24050002', full_name: 'Sinh viên khác', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '3.80', cumulative_earned_credits: '78' }
], { scope: 'school', metric: 'gpa', viewerMssv: '24050001' });
assert.equal(leaderboard[0].hang, 1);
assert.match(leaderboard[0].mssv, /•/);
assert.equal(leaderboard[1].la_sinh_vien_hien_tai, true);
assert.equal(leaderboard[1].mssv, '24050001');

const overallLeaderboard = AcademicRankingInternals.buildLeaderboard([
  { mssv: '24050001', full_name: 'Bạn', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '3.42', cumulative_earned_credits: '82' },
  { mssv: '24050002', full_name: 'Sinh viên khác', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '3.80', cumulative_earned_credits: '78' }
], { scope: 'school', metric: 'overall', viewerMssv: '24050001' });
assert.equal(overallLeaderboard[0].hang, 1);
assert.equal(overallLeaderboard[0].gpa_tich_luy, 3.8);
assert.equal(overallLeaderboard[0].tin_chi_tich_luy, 78);
assert.equal('gia_tri' in overallLeaderboard[0], false);

// Tie-break in overall mode: equal overall score (4.00 * 90 === 3.60 * 100 === 360)
// keeps the same rank (hang = 1) but orders higher GPA ahead of alphabetical name.
const overallTieBreak = AcademicRankingInternals.buildLeaderboard([
  { mssv: '24050011', full_name: 'An Nguyễn', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '3.60', cumulative_earned_credits: '100' },
  { mssv: '24050012', full_name: 'Vũ Trần', class_code: '27TH01', faculty_code: 'TH', institute_code: 'TH-DT', cohort: 27, cumulative_gpa_4: '4.00', cumulative_earned_credits: '90' }
], { scope: 'school', metric: 'overall', viewerMssv: '24050011' });
assert.equal(overallTieBreak[0].hang, 1);
assert.equal(overallTieBreak[1].hang, 1);
assert.equal(overallTieBreak[0].ho_ten, 'Vũ Trần');
assert.equal(overallTieBreak[0].gpa_tich_luy, 4);
assert.equal(overallTieBreak[1].ho_ten, 'An Nguyễn');

// Consistent 2-decimal GPA rounding in prepareRankingStudents -> rankAllStudents
// matches PostgreSQL NUMERIC(5,2) and gpaLevel thresholds (3.596 -> 3.60 -> Xuất sắc).
const preparedRounded = AcademicRankingInternals.prepareRankingStudents(
  [
    { mssv: '24050101', nkhk: 25261, ma_lop: '27TH01', ten_sinh_vien: 'A', dtb_tich_luy_he_4: 3.596, so_tin_chi_dat_tich_luy: 80 },
    { mssv: '24050102', nkhk: 25261, ma_lop: '27TH01', ten_sinh_vien: 'B', dtb_tich_luy_he_4: 3.604, so_tin_chi_dat_tich_luy: 80 }
  ],
  [
    { mssv: '24050101', ten_day_du: 'A', ma_lop: '27TH01', ma_khoa: 'TH', hien_dien: 'Đang học' },
    { mssv: '24050102', ten_day_du: 'B', ma_lop: '27TH01', ma_khoa: 'TH', hien_dien: 'Đang học' }
  ],
  25261,
  new Map()
);
assert.equal(preparedRounded[0].gpa_tich_luy_he_4, 3.6);
assert.equal(preparedRounded[0].xep_loai_tich_luy, 'Xuất sắc');
assert.equal(preparedRounded[1].gpa_tich_luy_he_4, 3.6);
assert.equal(preparedRounded[1].xep_loai_tich_luy, 'Xuất sắc');
const rankedRounded = AcademicRankingInternals.rankAllStudents(preparedRounded);
assert.equal(rankedRounded[0].xep_hang.gpa_tich_luy.truong.hang, 1);
assert.equal(rankedRounded[1].xep_hang.gpa_tich_luy.truong.hang, 1);
assert.equal(rankedRounded[0].xep_hang.tong_hop.truong.hang, 1);
assert.equal(rankedRounded[1].xep_hang.tong_hop.truong.hang, 1);

assert.equal(
  BduIdentityInternals.findMssv({ data: { thong_tin_sinh_vien: { ma_sinh_vien: '24050001' } } }),
  '24050001'
);

// 2026-09-02 02:30 Asia/Ho_Chi_Minh -> 30 minutes until 03:00.
const beforeThree = Date.UTC(2026, 8, 1, 19, 30, 0);
assert.equal(millisecondsUntilNextRun(beforeThree), 30 * 60 * 1000);

// At exactly 03:00, schedule the next day instead of running twice.
const exactlyThree = Date.UTC(2026, 8, 1, 20, 0, 0);
assert.equal(millisecondsUntilNextRun(exactlyThree), 24 * 60 * 60 * 1000);

console.log('✓ Best-looking rank selection, leaderboard privacy, verified MSSV and 03:00 scheduler');
