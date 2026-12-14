import assert from 'node:assert/strict';
import test from 'node:test';
import { BduService } from '../backend/src/services/bdu.service.js';

test('loads the current final exam schedule and rejects partial responses', async t => {
  t.mock.method(BduService, 'getScheduleSemesters', async () => ({
    result: true, data: { hoc_ky_theo_ngay_hien_tai: '20262' }
  }));
  const row = {
    id_kqdk: 'abc', ten_mon: 'Toán', ngay_thi: '15/04/2027', gio_bat_dau: '08:00',
    ma_co_so: 'CS1', dia_diem_thi: 'Tòa A<br>   ', ma_phong: 'A1', ghi_chu_sv: 'private'
  };
  let total = 2;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://sv.bdu.edu.vn/api/epm/w-locdslichthisvtheohocky');
    assert.equal(options.headers.Authorization, 'Bearer test');
    const { filter, additional } = JSON.parse(options.body);
    assert.deepEqual(filter, { hoc_ky: 20262, is_giua_ky: false });
    const items = additional.paging.page === 1 ? [row] : [{ ten_mon: 'Anh', ma_mon: 'EN' }];
    return Response.json({ result: true, data: { total_items: total, total_pages: 2, ds_lich_thi: items } });
  });
  const result = await BduService.getExams('test');
  assert.equal(result.semester, 20262);
  assert.deepEqual(result.items[0], {
    key: 'abc', subject: 'Toán', date: '15/04/2027', time: '08:00', location: 'CS1 · Tòa A', room: 'A1'
  });
  assert.equal(result.items[1].date, '');
  total = 3;
  await assert.rejects(BduService.getExams('test'), /Incomplete/);
});
