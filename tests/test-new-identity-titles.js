import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { IdentityPresentationInternals } from '../backend/src/services/identity-presentation.service.js';
import { isCourseFailed } from '../backend/src/services/learning.service.js';

// 1. Kiểm tra cấu hình identity-items.json
const itemsJson = JSON.parse(fs.readFileSync('backend/src/config/identity-items.json', 'utf8'));
const ttcdsItem = itemsJson.find((i) => i.id === 'title:ttcds');
const chatgptItem = itemsJson.find((i) => i.id === 'title:chatgpt');
const doanItem = itemsJson.find((i) => i.id === 'title:pho-bi-thu-doan');
const namVuongItem = itemsJson.find((i) => i.id === 'title:nam-vuong');
const daicaItem = itemsJson.find((i) => i.id === 'title:dai-ca');
const tienboiItem = itemsJson.find((i) => i.id === 'title:tien-boi');
const devItem = itemsJson.find((i) => i.id === 'title:dev');
const khongDoiThuItem = itemsJson.find((i) => i.id === 'title:khong-doi-thu');
const hocTaiThiPhanItem = itemsJson.find((i) => i.id === 'title:hoc-tai-thi-phan');

// TTCDS giữ lại phong cách cũ (vip)
assert.ok(ttcdsItem, 'identity-items.json phải có title:ttcds');
assert.equal(ttcdsItem.label, '#TTCDS');
assert.equal(ttcdsItem.rarity, 'vip', '#TTCDS phải giữ nguyên phong cách (vip)');

// 3 danh hiệu còn lại mỗi cái 1 phong cách riêng biệt
assert.ok(chatgptItem, 'identity-items.json phải có title:chatgpt');
assert.equal(chatgptItem.label, '#ChatGPT');
assert.equal(chatgptItem.description, 'không biết thì hỏi AI');
assert.equal(chatgptItem.rarity, 'ai', '#ChatGPT có phong cách riêng biệt: ai');
assert.equal(chatgptItem.asset_key, 'chatgpt');
assert.equal(chatgptItem.metadata?.manual_grantable, true);

assert.ok(doanItem, 'identity-items.json phải có title:pho-bi-thu-doan');
assert.equal(doanItem.label, '#Phó bí thư đoàn');
assert.equal(doanItem.description, 'Phó bí thư đoàn trường');
assert.equal(doanItem.rarity, 'youth', '#Phó bí thư đoàn có phong cách riêng biệt: youth');
assert.equal(doanItem.asset_key, 'pho-bi-thu-doan');
assert.equal(doanItem.metadata?.manual_grantable, true);

assert.ok(namVuongItem, 'identity-items.json phải có title:nam-vuong');
assert.equal(namVuongItem.label, '#Nam vương');
assert.equal(namVuongItem.description, 'đẹp trai có gì sai');
assert.equal(namVuongItem.rarity, 'charm', '#Nam vương có phong cách riêng biệt: charm');
assert.equal(namVuongItem.metadata?.manual_grantable, true);

assert.ok(daicaItem, 'identity-items.json phải có title:dai-ca');
assert.equal(daicaItem.label, '#Đại ca');
assert.equal(daicaItem.rarity, 'epic');

assert.ok(tienboiItem, 'identity-items.json phải có title:tien-boi');
assert.equal(tienboiItem.label, '#Tiền bối');
assert.equal(tienboiItem.rarity, 'rare');

assert.ok(devItem, 'identity-items.json phải có title:dev');
assert.equal(devItem.label, '#Dev');
assert.equal(devItem.rarity, 'epic');

assert.ok(khongDoiThuItem, 'identity-items.json phải có title:khong-doi-thu');
assert.equal(khongDoiThuItem.label, '#Không đối thủ');
assert.equal(khongDoiThuItem.description, 'Top 1 toàn trường BDU');
assert.equal(khongDoiThuItem.rarity, 'legendary');

assert.ok(hocTaiThiPhanItem, 'identity-items.json phải có title:hoc-tai-thi-phan');
assert.equal(hocTaiThiPhanItem.label, '#Học tài thi phận');
assert.equal(hocTaiThiPhanItem.description, 'Dành cho sinh viên có môn học bị rớt');
assert.equal(hocTaiThiPhanItem.rarity, 'rare');

// 2. Kiểm tra migration 020, 021 và 022
const migrationSql020 = fs.readFileSync('database/migrations/020_new_identity_titles.sql', 'utf8');
assert.match(migrationSql020, /title:chatgpt/);
assert.match(migrationSql020, /title:pho-bi-thu-doan/);

const migrationSql021 = fs.readFileSync('database/migrations/021_top1_namvuong_and_failed_course_titles.sql', 'utf8');
assert.match(migrationSql021, /has_failed_course/);
assert.match(migrationSql021, /title:khong-doi-thu/);
assert.match(migrationSql021, /title:nam-vuong/);
assert.match(migrationSql021, /title:hoc-tai-thi-phan/);

const migrationSql022 = fs.readFileSync('database/migrations/022_separate_title_styles_and_rarities.sql', 'utf8');
assert.match(migrationSql022, /youth/);
assert.match(migrationSql022, /ai/);
assert.match(migrationSql022, /charm/);

// 3. Kiểm tra logic helper isCourseFailed
assert.equal(isCourseFailed({ ket_qua: 'Không đạt' }), true);
assert.equal(isCourseFailed({ dat_hp: 'rớt môn' }), true);
assert.equal(isCourseFailed({ diem_chu: 'F' }), true);
assert.equal(isCourseFailed({ diem_chu: 'F+' }), true);
assert.equal(isCourseFailed({ diem_chu: 'I' }), true);
assert.equal(isCourseFailed({ diem_4: 0.5 }), true);
assert.equal(isCourseFailed({ diem_10: 3.5 }), true);
assert.equal(isCourseFailed({ diem_chu: 'A', ket_qua: 'Đạt', diem_4: 3.8, diem_10: 8.5 }), false);

// 4. Kiểm tra logic phân bổ tự động trong buildTitleCatalog
// Top 1 toàn trường (#Không đối thủ)
const studentTop1 = IdentityPresentationInternals.buildTitleCatalog({
  mssv: '23010001',
  rankings: {
    tong_hop: { truong: { hang: 1 } }
  }
});
const titlesTop1 = studentTop1.map((t) => t.id);
assert.ok(titlesTop1.includes('title:khong-doi-thu'), 'Top 1 toàn trường phải nhận danh hiệu #Không đối thủ');

// Sinh viên có môn bị rớt (#Học tài thi phận)
const studentFailedCourse = IdentityPresentationInternals.buildTitleCatalog({
  mssv: '24050055',
  has_failed_course: true
});
const titlesFailed = studentFailedCourse.map((t) => t.id);
assert.ok(titlesFailed.includes('title:hoc-tai-thi-phan'), 'Sinh viên có môn rớt phải nhận #Học tài thi phận');

// Manual grants: 4 danh hiệu với 4 phong cách riêng biệt
const studentManualGrants = IdentityPresentationInternals.buildTitleCatalog({
  mssv: '24050126',
  manual_entitlements: [
    {
      id: 'title:ttcds',
      item_type: 'title',
      label: '#TTCDS',
      description: 'Trung tâm Chuyển đổi số BDU',
      rarity: 'vip',
      asset_key: 'ttcds',
      metadata: { tone: 'cyan' }
    },
    {
      id: 'title:chatgpt',
      item_type: 'title',
      label: '#ChatGPT',
      description: 'không biết thì hỏi AI',
      rarity: 'ai',
      asset_key: 'chatgpt',
      metadata: { tone: 'chatgpt' }
    },
    {
      id: 'title:pho-bi-thu-doan',
      item_type: 'title',
      label: '#Phó bí thư đoàn',
      description: 'Phó bí thư đoàn trường',
      rarity: 'youth',
      asset_key: 'pho-bi-thu-doan',
      metadata: { tone: 'youth' }
    },
    {
      id: 'title:nam-vuong',
      item_type: 'title',
      label: '#Nam vương',
      description: 'đẹp trai có gì sai',
      rarity: 'charm',
      asset_key: 'nam-vuong',
      metadata: { tone: 'charm' }
    }
  ]
});
const titlesManual = studentManualGrants.map((t) => t.id);
assert.ok(titlesManual.includes('title:ttcds'), 'Phải nạp #TTCDS (phong cách vip)');
assert.ok(titlesManual.includes('title:chatgpt'), 'Phải nạp #ChatGPT (phong cách ai)');
assert.ok(titlesManual.includes('title:pho-bi-thu-doan'), 'Phải nạp #Phó bí thư đoàn (phong cách youth)');
assert.ok(titlesManual.includes('title:nam-vuong'), 'Phải nạp #Nam vương (phong cách charm)');

const ttcdsObj = studentManualGrants.find((t) => t.id === 'title:ttcds');
const chatgptObj = studentManualGrants.find((t) => t.id === 'title:chatgpt');
const doanObj = studentManualGrants.find((t) => t.id === 'title:pho-bi-thu-doan');
const namVuongObj = studentManualGrants.find((t) => t.id === 'title:nam-vuong');

assert.equal(ttcdsObj.rarity, 'vip', 'TTCDS giữ nguyên phong cách vip');
assert.equal(chatgptObj.rarity, 'ai', 'ChatGPT phong cách ai');
assert.equal(doanObj.rarity, 'youth', 'Phó bí thư đoàn phong cách youth');
assert.equal(namVuongObj.rarity, 'charm', 'Nam vương phong cách charm');
assert.equal(namVuongObj.detail, 'đẹp trai có gì sai');

// 5. Kiểm tra cấu trúc badge danh hiệu (legendary/vip/ai/youth/charm) và CSS
// 7. Kiểm tra giới hạn 4 danh hiệu
assert.equal(IdentityPresentationInternals.MAX_DISPLAYED_TITLES, 4, 'Giới hạn danh hiệu hiển thị phải là 4');

// 8. Kiểm tra migration 023 và identity-items.json có 7 danh hiệu mới
const migrationSql023 = fs.readFileSync('database/migrations/023_gpa_and_new_achievement_titles.sql', 'utf8');
assert.match(migrationSql023, /title:hoc-than/);
assert.match(migrationSql023, /title:tinh-hoa-bdu/);
assert.match(migrationSql023, /title:bat-bai-mon-phai/);
assert.match(migrationSql023, /title:con-nha-nguoi-ta/);
assert.match(migrationSql023, /title:tho-san-tin-chi/);
assert.match(migrationSql023, /title:cu-dem-luyen-thi/);
assert.match(migrationSql023, /title:tay-to-ganh-team/);

const hocThanItem = itemsJson.find((i) => i.id === 'title:hoc-than');
const tinhHoaItem = itemsJson.find((i) => i.id === 'title:tinh-hoa-bdu');
const batBaiItem = itemsJson.find((i) => i.id === 'title:bat-bai-mon-phai');
const conNhaItem = itemsJson.find((i) => i.id === 'title:con-nha-nguoi-ta');
const thoSanItem = itemsJson.find((i) => i.id === 'title:tho-san-tin-chi');
const cuDemItem = itemsJson.find((i) => i.id === 'title:cu-dem-luyen-thi');
const tayToItem = itemsJson.find((i) => i.id === 'title:tay-to-ganh-team');

assert.ok(hocThanItem && hocThanItem.rarity === 'legendary');
assert.ok(tinhHoaItem && tinhHoaItem.rarity === 'epic');
assert.ok(batBaiItem && batBaiItem.rarity === 'epic');
assert.ok(conNhaItem && conNhaItem.rarity === 'legendary');
assert.ok(thoSanItem && thoSanItem.rarity === 'epic');
assert.ok(cuDemItem && cuDemItem.rarity === 'rare');
assert.ok(tayToItem && tayToItem.rarity === 'rare');

// 9. Kiểm tra logic auto-unlock cho cả 7 danh hiệu
// GPA >= 3.6 -> #Học thần & #Tinh hoa BDU
const studentHighGpa = IdentityPresentationInternals.buildTitleCatalog({
  mssv: '24050100',
  cumulative_gpa_4: 3.75,
  cumulative_earned_credits: 85,
  has_failed_course: false,
  has_perfect_semester: true,
  has_heavy_semester: true,
  clans: [{ id: 1, name: 'CLB Dev', tag: 'DEV', role: 'leader' }]
});
const highGpaTitles = studentHighGpa.map((t) => t.id);
assert.ok(highGpaTitles.includes('title:hoc-than'), 'GPA 3.75 phải nhận #Học thần');
assert.ok(highGpaTitles.includes('title:tinh-hoa-bdu'), 'GPA 3.75 phải nhận #Tinh hoa BDU');
assert.ok(highGpaTitles.includes('title:bat-bai-mon-phai'), 'Tích lũy 85 tín chỉ chưa rớt môn phải nhận #Bất bại môn phái');
assert.ok(highGpaTitles.includes('title:tho-san-tin-chi'), 'Tích lũy 85 tín chỉ phải nhận #Thợ săn tín chỉ');
assert.ok(highGpaTitles.includes('title:con-nha-nguoi-ta'), 'Học kỳ GPA 4.0 phải nhận #Con nhà người ta');
assert.ok(highGpaTitles.includes('title:cu-dem-luyen-thi'), 'Học kỳ >= 18 tín chỉ GPA >= 3.0 phải nhận #Cú đêm luyện thi');
assert.ok(highGpaTitles.includes('title:tay-to-ganh-team'), 'Có clan phải nhận #Tay to gánh team');

// Sinh viên GPA 3.3, rớt môn, 40 tín chỉ
const studentMidGpa = IdentityPresentationInternals.buildTitleCatalog({
  mssv: '24050200',
  cumulative_gpa_4: 3.30,
  cumulative_earned_credits: 40,
  has_failed_course: true,
  has_community_contribution: true
});
const midGpaTitles = studentMidGpa.map((t) => t.id);
assert.equal(midGpaTitles.includes('title:hoc-than'), false, 'GPA 3.30 không được nhận #Học thần');
assert.ok(midGpaTitles.includes('title:tinh-hoa-bdu'), 'GPA 3.30 phải nhận #Tinh hoa BDU');
assert.equal(midGpaTitles.includes('title:bat-bai-mon-phai'), false, 'Rớt môn không được nhận #Bất bại môn phái');
assert.equal(midGpaTitles.includes('title:tho-san-tin-chi'), false, '40 tín chỉ chưa đạt #Thợ săn tín chỉ');
assert.ok(midGpaTitles.includes('title:hoc-tai-thi-phan'), 'Rớt môn phải nhận #Học tài thi phận');
assert.ok(midGpaTitles.includes('title:tay-to-ganh-team'), 'Có đóng góp tài liệu phải nhận #Tay to gánh team');

// 10. Kiểm tra CSS các danh hiệu mới
const styleCss = fs.readFileSync('frontend/public/css/style.css', 'utf8');
assert.match(styleCss, /\.identity-title-badge\.rarity-vip/);
assert.match(styleCss, /\.identity-title-badge\.title-chatgpt/);
assert.match(styleCss, /\.identity-title-badge\.title-pho-bi-thu-doan/);
assert.match(styleCss, /\.identity-title-badge\.title-nam-vuong/);
assert.match(styleCss, /\.identity-title-badge\.title-hoc-than/);
assert.match(styleCss, /hocthan-thunder-pulse/);
assert.match(styleCss, /\.identity-title-badge\.title-tinh-hoa-bdu/);
assert.match(styleCss, /\.identity-title-badge\.title-bat-bai-mon-phai/);
assert.match(styleCss, /\.identity-title-badge\.title-con-nha-nguoi-ta/);
assert.match(styleCss, /connha-twinkle/);
assert.match(styleCss, /\.identity-title-badge\.title-tho-san-tin-chi/);
assert.match(styleCss, /\.identity-title-badge\.title-cu-dem-luyen-thi/);
assert.match(styleCss, /\.identity-title-badge\.title-tay-to-ganh-team/);

console.log('✓ Tất cả kiểm thử nâng giới hạn danh hiệu (3 -> 4) và 7 danh hiệu mới đã VƯỢT QUA thành công!');

