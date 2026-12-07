import assert from 'node:assert/strict';
import {
  compactSignatureForAttachment,
  sanitizeSignaturePayload
} from '../backend/src/utils/signature-validator.js';
import {
  isAchievementCardAttachment,
  sanitizeAchievementCardAttachment
} from '../backend/src/services/community.service.js';
import { formatHighlightRankFromSnapshot } from '../backend/src/services/academic-ranking.service.js';

const SAMPLE_SIGNATURE = {
  version: 1,
  aspect: 2.4,
  penStyle: 'gold-foil',
  strokeWidth: 3.5,
  strokes: [
    [
      { x: 0.1, y: 0.7, t: 100 },
      { x: 0.3, y: 0.3, t: 160 },
      { x: 0.55, y: 0.65, t: 240 }
    ],
    [
      { x: 0.2, y: 0.85, t: 350 },
      { x: 0.8, y: 0.82, t: 480 }
    ]
  ]
};

// 1. Validator chấp nhận chữ ký hợp lệ và dịch mốc t0 về 0
const valid = sanitizeSignaturePayload(SAMPLE_SIGNATURE);
assert.ok(valid, 'Chữ ký hợp lệ phải được chấp nhận');
assert.equal(valid.pointCount, 5);
assert.equal(valid.signature.strokes[0][0].t, 0, 'Mốc thời gian bắt đầu phải chuẩn hóa về 0');
assert.equal(valid.signature.penStyle, 'gold-foil');

// 2. Validator lọc penStyle lạ về mặc định và từ chối tọa độ/kích thước sai
const unknownPen = sanitizeSignaturePayload({ ...SAMPLE_SIGNATURE, penStyle: 'javascript:alert(1)' });
assert.equal(unknownPen.signature.penStyle, 'gold-foil');
assert.equal(sanitizeSignaturePayload({ strokes: [] }), null);
assert.equal(sanitizeSignaturePayload({ strokes: [[{ x: 0.1, y: 0.2, t: 0 }]] }), null);
assert.equal(sanitizeSignaturePayload({ strokes: [[{ x: 5, y: 0.2, t: 0 }, { x: 0.3, y: 0.4, t: 10 }]] }), null);

// 3. Compact chữ ký lớn xuống <= 600 điểm khi gắn lên Confession
const denseStroke = Array.from({ length: 900 }, (_, i) => ({
  x: Math.min(1, i / 900),
  y: 0.5 + Math.sin(i / 25) * 0.2,
  t: i * 5
}));
const compacted = compactSignatureForAttachment({
  version: 1,
  aspect: 2.4,
  penStyle: 'royal-ink',
  strokeWidth: 4,
  strokes: [denseStroke]
});
assert.ok(compacted, 'Chữ ký 900 điểm phải rút gọn hợp lệ');
const compactedCount = compacted.strokes.reduce((sum, s) => sum + s.length, 0);
assert.ok(compactedCount <= 600, `Số điểm rút gọn phải <= 600, nhận ${compactedCount}`);

// 4. Achievement card nhận diện, chống giả mạo tier, và che danh tính khi ẩn danh
assert.equal(isAchievementCardAttachment({ type: 'achievement_card' }), true);
assert.equal(isAchievementCardAttachment({ type: 'grade_card' }), false);

const spoofedCard = sanitizeAchievementCardAttachment({
  type: 'achievement_card',
  student_name: 'Nguyễn Văn A',
  mssv: '23050128',
  cohort: 'K26',
  faculty: 'CNTT, Robot & TTNT',
  class_name: '26TH01',
  gpa_4: 2.4,
  gpa_10: 6.2,
  credits: 70,
  rank_label: '#12 trong lớp',
  rank_top_caption: '12/40 trong lớp',
  tier: 'excellent',
  signature: SAMPLE_SIGNATURE
});
assert.equal(spoofedCard.tier, 'average', 'Server phải tự tính lại tier từ GPA thật, không tin tier client gửi');
assert.equal(spoofedCard.student_name, 'Nguyễn Văn A');
assert.equal(spoofedCard.rank_label, '#12 trong lớp');
assert.equal(spoofedCard.rank_top_caption, '12/40 trong lớp');
assert.ok(spoofedCard.signature, 'Bài công khai phải giữ lại chữ ký rút gọn');

const anonCard = sanitizeAchievementCardAttachment({
  type: 'achievement_card',
  student_name: 'Nguyễn Văn A',
  mssv: '23050128',
  cohort: 'K26',
  faculty: 'CNTT, Robot & TTNT',
  class_name: '26TH01',
  gpa_4: 3.84,
  gpa_10: 9.18,
  credits: 112,
  rank_label: '#1 toàn trường',
  rank_top_caption: 'Top 1% toàn trường',
  tier: 'excellent',
  signature: SAMPLE_SIGNATURE
}, { isAnonymous: true });
assert.equal(anonCard.tier, 'excellent');
assert.equal(anonCard.is_anonymous, true);
assert.equal(anonCard.student_name, 'Sinh viên BDU ẩn danh');
assert.equal(anonCard.mssv, '');
assert.equal(anonCard.class_name, '');
assert.equal(anonCard.rank_label, '#1 toàn trường');
assert.equal(anonCard.rank_top_caption, 'Top 1% toàn trường');
assert.equal(anonCard.signature, null, 'Chế độ ẩn danh bắt buộc xóa sạch chữ ký tay');

const noRankCard = sanitizeAchievementCardAttachment({
  type: 'achievement_card',
  student_name: 'Nguyễn Văn B',
  gpa_4: 3.5,
  credits: 90,
  rank_label: '',
  rank_top_caption: 'Top 1% toàn trường'
});
assert.equal(noRankCard.rank_label, '');
assert.equal(noRankCard.rank_top_caption, '', 'Không có rank_label thì phải xóa rank_top_caption');

const top1Rank = formatHighlightRankFromSnapshot({
  tong_hop: { truong: { hang: 1, tong_sinh_vien: 640 } },
  gpa_tich_luy: { lop: { hang: 1, tong_sinh_vien: 45 } }
});
assert.deepEqual(top1Rank, { label: '#1 toàn trường', topCaption: 'Top 1% toàn trường' });

const lowerClassRank = formatHighlightRankFromSnapshot({
  tong_hop: { truong: { hang: 200, tong_sinh_vien: 640 } },
  gpa_tich_luy: { lop: { hang: 30, tong_sinh_vien: 100 } }
}, '#30 trong lớp');
assert.deepEqual(lowerClassRank, { label: '#30 trong lớp', topCaption: '30/100 trong lớp' });

// Từ chối thẻ thiếu mọi chỉ số học lực
assert.equal(sanitizeAchievementCardAttachment({ type: 'achievement_card', student_name: 'Test' }), null);

console.log('test-student-signature: ok');
