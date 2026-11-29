import assert from 'node:assert/strict';
import {
  DEFAULT_MESSAGE,
  DEFAULT_TITLE,
  LOCKABLE_GROUPS,
  MAX_MESSAGE_LENGTH,
  MAX_TITLE_LENGTH,
  SERVICE_LOCK_SETTING_KEY,
  ServiceLockService
} from '../backend/src/services/service-lock.service.js';
import { LOCKABLE_FEATURE_IDS } from '@bdu/shared/feature-groups';
import { SystemSettingsService } from '../backend/src/services/system-settings.service.js';

// Test đơn vị cho ServiceLockService theo nhóm: monkey-patch
// SystemSettingsService để không cần DB. Mỗi ca in một dòng ✓/✗; cuối cùng
// đặt exitCode=1 nếu có ca đỏ để `node tests/test-service-lock.service.js`
// fail-closed đúng cách.

const originalGet = SystemSettingsService.get;
const originalSet = SystemSettingsService.set;
const originalGetRecord = SystemSettingsService.getRecord;

// Ghi lại mọi lần gọi set để khẳng định service lưu đúng shape và không ghi khi dữ liệu sai.
const setCalls = [];

// Ghi lại mọi lần gọi get/getRecord để khẳng định service đọc đúng key.
const getCalls = [];

let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ${name}`);
    console.log(`    ${error && error.message ? error.message : error}`);
  }
}

function stubGet(value) {
  SystemSettingsService.get = async (...args) => {
    getCalls.push(args);
    return value;
  };
}

function stubGetError(error) {
  SystemSettingsService.get = async (...args) => {
    getCalls.push(args);
    throw error;
  };
}

function stubSet(record) {
  SystemSettingsService.set = async (...args) => {
    setCalls.push(args);
    return record;
  };
}

function stubGetRecord(record) {
  SystemSettingsService.getRecord = async () => record;
}

function resetCalls() {
  setCalls.length = 0;
  getCalls.length = 0;
}

try {
  await check('LOCKABLE_GROUPS khớp 11 nhóm lockable của taxonomy', async () => {
    assert.deepEqual(
      LOCKABLE_GROUPS.map((g) => g.id),
      LOCKABLE_FEATURE_IDS
    );
    assert.equal(LOCKABLE_GROUPS.length, 11);
    assert.ok(
      LOCKABLE_GROUPS.every((g) => typeof g.id === 'string' && typeof g.label === 'string')
    );
    assert.ok(!LOCKABLE_GROUPS.some((g) => g.id === 'portal'));
  });

  await check('getStatus mặc định đủ 11 khoá khi chưa có bản ghi', async () => {
    resetCalls();
    stubGet(null);
    const status = await ServiceLockService.getStatus();
    assert.deepEqual(getCalls[0], [SERVICE_LOCK_SETTING_KEY]);
    assert.deepEqual(Object.keys(status.groups).sort(), [...LOCKABLE_FEATURE_IDS].sort());
    for (const id of LOCKABLE_FEATURE_IDS) {
      assert.deepEqual(status.groups[id], {
        locked: false,
        title: DEFAULT_TITLE,
        message: DEFAULT_MESSAGE
      });
    }
  });

  await check('getStatus chuẩn hoá nhóm thiếu trường', async () => {
    resetCalls();
    stubGet({ groups: { wordfmt: { locked: true } } });
    const status = await ServiceLockService.getStatus();
    assert.deepEqual(status.groups.wordfmt, {
      locked: true,
      title: DEFAULT_TITLE,
      message: DEFAULT_MESSAGE
    });
    // Nhóm còn lại giữ mặc định mở, không bị lây trạng thái khoá.
    assert.equal(status.groups.vocab.locked, false);
  });

  await check('getStatus fail-open khi DB lỗi', async () => {
    resetCalls();
    stubGetError(new Error('DB đang lỗi'));
    const status = await ServiceLockService.getStatus();
    assert.deepEqual(Object.keys(status.groups).sort(), [...LOCKABLE_FEATURE_IDS].sort());
    for (const id of LOCKABLE_FEATURE_IDS) {
      assert.equal(status.groups[id].locked, false);
    }
  });

  await check('getStatus coi bản ghi legacy như cả 11 nhóm đang khoá', async () => {
    resetCalls();
    stubGet({ locked: true, title: 'T', message: 'M' });
    const status = await ServiceLockService.getStatus();
    assert.equal(Object.keys(status.groups).length, 11);
    for (const id of LOCKABLE_FEATURE_IDS) {
      assert.deepEqual(status.groups[id], { locked: true, title: 'T', message: 'M' });
    }
  });

  await check('getAdminStatus trả groups + catalog + metadata', async () => {
    resetCalls();
    stubGetRecord({
      key: SERVICE_LOCK_SETTING_KEY,
      value: { groups: { vocab: { locked: true, title: 'Bảo trì', message: 'Chờ chút' } } },
      updated_at: '2026-10-12T00:00:00.000Z',
      updated_by: 'ADMIN_1'
    });
    const data = await ServiceLockService.getAdminStatus();
    assert.equal(data.updated_at, '2026-10-12T00:00:00.000Z');
    assert.equal(data.updated_by, 'ADMIN_1');
    assert.deepEqual(data.groups.vocab, { locked: true, title: 'Bảo trì', message: 'Chờ chút' });
    assert.equal(data.groups.wordfmt.locked, false);
    assert.equal(data.catalog.length, 11);
    assert.deepEqual(
      data.catalog.map((g) => g.id),
      LOCKABLE_FEATURE_IDS
    );
  });

  await check('getAdminStatus chưa có bản ghi thì metadata null và dùng default', async () => {
    resetCalls();
    stubGetRecord(null);
    const data = await ServiceLockService.getAdminStatus();
    assert.deepEqual(Object.keys(data.groups).sort(), [...LOCKABLE_FEATURE_IDS].sort());
    for (const id of LOCKABLE_FEATURE_IDS) {
      assert.equal(data.groups[id].locked, false);
    }
    assert.equal(data.updated_at, null);
    assert.equal(data.updated_by, null);
  });

  await check('getAdminStatus fail-open khi DB lỗi', async () => {
    resetCalls();
    SystemSettingsService.getRecord = async () => {
      throw new Error('DB đang lỗi');
    };
    const data = await ServiceLockService.getAdminStatus();
    assert.equal(data.groups.vocab.locked, false);
    assert.equal(data.groups.vocab.title, DEFAULT_TITLE);
    assert.equal(data.catalog.length, 11);
    assert.equal(data.updated_at, null);
    assert.equal(data.updated_by, null);
  });

  await check('setGroupStatus ghi đúng nhóm và trim chuỗi', async () => {
    resetCalls();
    stubGet({ groups: {} });
    stubSet({
      key: SERVICE_LOCK_SETTING_KEY,
      value: { groups: { vocab: { locked: true, title: 'A', message: 'M' } } },
      updated_at: '2026-10-12T00:00:00.000Z',
      updated_by: 'ADMIN'
    });
    const result = await ServiceLockService.setGroupStatus(
      { group: 'vocab', locked: true, title: ' A ', message: 'M' },
      'ADMIN'
    );
    assert.deepEqual(setCalls[0], [
      SERVICE_LOCK_SETTING_KEY,
      { groups: { vocab: { locked: true, title: 'A', message: 'M' } } },
      'ADMIN'
    ]);
    assert.equal(result.updated_by, 'ADMIN');
    assert.deepEqual(result.groups.vocab, { locked: true, title: 'A', message: 'M' });
  });

  await check('setGroupStatus giữ nguyên nhóm khác', async () => {
    resetCalls();
    stubGet({
      groups: { wordfmt: { locked: true, title: 'W', message: 'Wm' } }
    });
    stubSet({ value: {}, updated_at: null, updated_by: 'ADMIN' });
    await ServiceLockService.setGroupStatus({ group: 'vocab', locked: true }, 'ADMIN');
    const saved = setCalls[0][1];
    assert.equal(saved.groups.wordfmt.locked, true);
    assert.equal(saved.groups.wordfmt.title, 'W');
    assert.equal(saved.groups.vocab.locked, true);
  });

  await check('setGroupStatus loại key lạ khỏi bản ghi khi ghi', async () => {
    resetCalls();
    // Key rác có sẵn trong raw `groups` (do tay người sửa DB hoặc deploy lệch)
    // không được lan truyền sang bản ghi mới: khi ghi chỉ giữ nhóm lockable.
    stubGet({
      groups: {
        vocab: { locked: true, title: 'V', message: 'Vm' },
        portal: { locked: true, title: 'P', message: 'Pm' },
        xxx: { locked: true, title: 'X', message: 'Xm' }
      }
    });
    stubSet({ value: {}, updated_at: null, updated_by: 'ADMIN' });
    await ServiceLockService.setGroupStatus({ group: 'wordfmt', locked: true }, 'ADMIN');
    const saved = setCalls[0][1];
    assert.equal('portal' in saved.groups, false, 'key portal phải bị loại');
    assert.equal('xxx' in saved.groups, false, 'key lạ phải bị loại');
    assert.equal(saved.groups.vocab.locked, true, 'nhóm lockable khác phải giữ nguyên');
    assert.equal(saved.groups.wordfmt.locked, true, 'nhóm vừa sửa phải được ghi');
  });

  await check('setGroupStatus trên bản ghi legacy không mở oan nhóm khác', async () => {
    resetCalls();
    stubGet({ locked: true, title: 'T', message: 'M' });
    stubSet({ value: {}, updated_at: null, updated_by: 'ADMIN' });
    await ServiceLockService.setGroupStatus({ group: 'vocab', locked: false }, 'ADMIN');
    const saved = setCalls[0][1];
    // Vì sao assert đủ 11 khoá: bản ghi cũ khóa toàn site, nếu merge chỉ ghi nhóm
    // vừa sửa thì 9 nhóm còn lại mất trạng thái khóa (tự mở oan sau deploy).
    assert.deepEqual(Object.keys(saved.groups).sort(), [...LOCKABLE_FEATURE_IDS].sort());
    assert.equal(saved.groups.vocab.locked, false);
    for (const id of LOCKABLE_FEATURE_IDS) {
      if (id === 'vocab') continue;
      assert.equal(saved.groups[id].locked, true);
      assert.equal(saved.groups[id].title, 'T');
      assert.equal(saved.groups[id].message, 'M');
    }
  });

  await check('setGroupStatus từ chối group lạ (portal và xxx)', async () => {
    resetCalls();
    stubSet({});
    await assert.rejects(
      () => ServiceLockService.setGroupStatus({ group: 'portal', locked: true }, 'X'),
      (error) => error.status === 400
    );
    await assert.rejects(
      () => ServiceLockService.setGroupStatus({ group: 'xxx', locked: true }, 'X'),
      (error) => error.status === 400
    );
    assert.equal(setCalls.length, 0, 'không được gọi set khi group lạ');
  });

  await check('setGroupStatus từ chối locked không phải boolean', async () => {
    resetCalls();
    stubSet({});
    await assert.rejects(
      () => ServiceLockService.setGroupStatus({ group: 'vocab', locked: 'true' }, 'X'),
      (error) => error.status === 400
    );
    assert.equal(setCalls.length, 0, 'không được gọi set khi locked sai kiểu');
  });

  await check('setGroupStatus từ chối title quá dài', async () => {
    resetCalls();
    stubSet({});
    await assert.rejects(
      () =>
        ServiceLockService.setGroupStatus(
          { group: 'vocab', locked: true, title: 'a'.repeat(MAX_TITLE_LENGTH + 1) },
          'X'
        ),
      (error) => error.status === 400
    );
    assert.equal(setCalls.length, 0, 'không được gọi set khi title quá dài');
  });

  await check('setGroupStatus từ chối message quá dài', async () => {
    resetCalls();
    stubSet({});
    await assert.rejects(
      () =>
        ServiceLockService.setGroupStatus(
          { group: 'vocab', locked: true, message: 'a'.repeat(MAX_MESSAGE_LENGTH + 1) },
          'X'
        ),
      (error) => error.status === 400
    );
    assert.equal(setCalls.length, 0, 'không được gọi set khi message quá dài');
  });

  await check('setGroupStatus điền default khi thiếu nội dung', async () => {
    resetCalls();
    stubGet({ groups: {} });
    stubSet({ value: {} });
    await ServiceLockService.setGroupStatus({ group: 'vocab', locked: true }, 'X');
    assert.deepEqual(setCalls[0][1].groups.vocab, {
      locked: true,
      title: DEFAULT_TITLE,
      message: DEFAULT_MESSAGE
    });
  });
} finally {
  SystemSettingsService.get = originalGet;
  SystemSettingsService.set = originalSet;
  SystemSettingsService.getRecord = originalGetRecord;
}

if (failed > 0) {
  console.log(`✗ ServiceLockService: ${failed} ca thất bại.`);
  process.exitCode = 1;
} else {
  console.log('✓ ServiceLockService: toàn bộ ca đạt.');
}
