import assert from 'node:assert/strict';
import { closeDatabase, query } from '../backend/src/db/database.js';
import { BduIdentityService } from '../backend/src/services/bdu-identity.service.js';
import { PermissionService } from '../backend/src/services/permission.service.js';
import { TtcdsService } from '../backend/src/services/ttcds.service.js';
import { TtcdsStudentService } from '../backend/src/services/ttcds-student.service.js';
import { TtcdsController } from '../backend/src/modules/ttcds/ttcds.controller.js';

if (!process.env.DATABASE_URL) {
  console.log('Skipping test: DATABASE_URL not configured.');
  process.exit(0);
}

const VIEW_MSSV = 'TEST_TTCDS_APIVIEW';
const CREATE_MSSV = 'TEST_TTCDS_APICREATE';
const OTHER_MSSV = 'TEST_TTCDS_APIOTHER';
const SYS_MSSV = 'TEST_TTCDS_APISYS';
const NO_TAG_MSSV = 'TEST_TTCDS_APINOTAG';
const MEMBER_MSSV = 'TEST_TTCDS_APISV1';
const OUTSIDER_MSSV = 'TEST_TTCDS_APISV9';

const TOKENS = {
  view: 'ttcds-api-view-token',
  create: 'ttcds-api-create-token',
  other: 'ttcds-api-other-token',
  sys: 'ttcds-api-sys-token',
  noTag: 'ttcds-api-notag-token'
};

const STUDENT_FIXTURE = {
  tim_thay: true,
  ho_so: { mssv: MEMBER_MSSV, ho_ten: 'SV Test API' },
  gpa_hoc_ky: [],
  diem_danh: [],
  bang_diem: [],
  diem_danh_mon: [],
  thoi_khoa_bieu: [],
  ren_luyen: [{ nkhk: '20251', diem_ren_luyen: 88, xep_loai: 'Tot' }],
  su_kien: []
};

const originalCan = PermissionService.can;
const originalIsSystemOwner = PermissionService.isSystemOwner;
const originalSearch = TtcdsStudentService.searchStudents;
const originalGetStudent = TtcdsStudentService.getStudent;
const originalGetAttendance = TtcdsStudentService.getAttendance;

function mockReq({ token, params = {}, queryParams = {}, body = null } = {}) {
  return {
    headers: { authorization: `Bearer ${token}` },
    params,
    query: queryParams,
    body
  };
}

function mockRes() {
  const captured = { statusCode: 200, payload: null, headers: {} };
  const res = {
    status(code) {
      captured.statusCode = code;
      return res;
    },
    json(payload) {
      captured.payload = payload;
      return res;
    },
    setHeader(name, value) {
      captured.headers[name] = value;
    }
  };
  return { res, captured };
}

async function cleanupTestData() {
  await query("DELETE FROM ttcds_groups WHERE owner_mssv LIKE 'TEST_TTCDS_API%'");
  await query("DELETE FROM ttcds_permissions WHERE mssv LIKE 'TEST_TTCDS_API%'");
  await query("DELETE FROM ttcds_audit_logs WHERE actor_mssv LIKE 'TEST_TTCDS_API%' OR target_mssv LIKE 'TEST_TTCDS_API%'");
  await query("DELETE FROM identity_entitlement_grants WHERE mssv LIKE 'TEST_TTCDS_API%'");
  await query("DELETE FROM students WHERE mssv LIKE 'TEST_TTCDS_API%'");
}

async function runTtcdsApiTest() {
  console.log('Bat dau kiem thu /api/ttcds (controller + DB that, service stub)...');

  BduIdentityService.register(TOKENS.view, VIEW_MSSV, { expiresIn: 600 });
  BduIdentityService.register(TOKENS.create, CREATE_MSSV, { expiresIn: 600 });
  BduIdentityService.register(TOKENS.other, OTHER_MSSV, { expiresIn: 600 });
  BduIdentityService.register(TOKENS.sys, SYS_MSSV, { expiresIn: 600 });
  BduIdentityService.register(TOKENS.noTag, NO_TAG_MSSV, { expiresIn: 600 });

  // Moi TEST user tru NO_TAG_MSSV deu co nametag #TTCDS; chi SYS la system owner.
  PermissionService.can = async (mssv) =>
    String(mssv || '').trim().toUpperCase() !== NO_TAG_MSSV;
  PermissionService.isSystemOwner = async (mssv) =>
    String(mssv || '').trim().toUpperCase() === SYS_MSSV;

  // Stub service: khong doc kho odp_* that trong test controller nay.
  TtcdsStudentService.searchStudents = async () => ({ ket_qua: [] });
  TtcdsStudentService.getStudent = async (mssv) => {
    const clean = String(mssv).toUpperCase();
    if (clean === MEMBER_MSSV || clean === OUTSIDER_MSSV) {
      return { ...STUDENT_FIXTURE, ho_so: { ...STUDENT_FIXTURE.ho_so, mssv: clean } };
    }
    const err = new Error('Khong tim thay sinh vien');
    err.status = 404;
    throw err;
  };
  TtcdsStudentService.getAttendance = async () => ({ tong_so_buoi: 0, so_buoi_vang: 0, nhat_ky: [] });

  try {
    await cleanupTestData();
    await TtcdsService.setLevel({ mssv: VIEW_MSSV, level: 'view', grantedBy: SYS_MSSV });
    await TtcdsService.setLevel({ mssv: CREATE_MSSV, level: 'create', grantedBy: SYS_MSSV });
    await TtcdsService.setLevel({ mssv: OTHER_MSSV, level: 'create', grantedBy: SYS_MSSV });

    console.log('--- [Test 1] user view POST group -> 403 ---');
    {
      const { res, captured } = mockRes();
      await TtcdsController.createGroup(
        mockReq({ token: TOKENS.view, body: { name: 'Nhom K29', nien_khoa: 'K29' } }),
        res
      );
      assert.equal(captured.statusCode, 403);
      assert.equal(captured.payload.result, false);
    }
    console.log('PASSED: view khong duoc tao group.');

    console.log('--- [Test 2] user create POST group K29 -> 201 + audit ---');
    let groupId;
    {
      const { res, captured } = mockRes();
      await TtcdsController.createGroup(
        mockReq({ token: TOKENS.create, body: { name: 'Nhom K29', nien_khoa: 'K29' } }),
        res
      );
      assert.equal(captured.statusCode, 201);
      assert.equal(captured.payload.result, true);
      assert.ok(captured.payload.data?.id, 'POST group phai tra ve group co id');
      groupId = captured.payload.data.id;
      const audit = await query(
        "SELECT action FROM ttcds_audit_logs WHERE actor_mssv = $1 AND target_group_id = $2 AND action = 'group.create'",
        [CREATE_MSSV, groupId]
      );
      assert.equal(audit.rowCount, 1, 'createGroup phai ghi audit group.create');
    }
    console.log('PASSED: create tao group 201 + audit.');

    console.log('--- [Test 3] owner khac GET members -> 403; chu group GET -> 200 + cache headers ---');
    {
      const forbidden = mockRes();
      await TtcdsController.listMembers(
        mockReq({ token: TOKENS.other, params: { id: groupId } }),
        forbidden.res
      );
      assert.equal(forbidden.captured.statusCode, 403);
      assert.equal(forbidden.captured.payload.result, false);

      const allowed = mockRes();
      await TtcdsController.listMembers(
        mockReq({ token: TOKENS.create, params: { id: groupId } }),
        allowed.res
      );
      assert.equal(allowed.captured.statusCode, 200);
      assert.equal(allowed.captured.payload.result, true);
      assert.equal(allowed.captured.headers['Cache-Control'], 'private, no-store');
      assert.equal(allowed.captured.headers.Vary, 'Authorization');
    }
    console.log('PASSED: members chi chu group (hoac system owner) duoc xem.');

    console.log('--- [Test 4] GET students/:mssv la thanh vien -> 200 giu ren_luyen ---');
    {
      const add = mockRes();
      await TtcdsController.addMember(
        mockReq({ token: TOKENS.create, params: { id: groupId }, body: { mssv: MEMBER_MSSV } }),
        add.res
      );
      assert.equal(add.captured.statusCode, 200);
      assert.equal(add.captured.payload.result, true);

      const detail = mockRes();
      await TtcdsController.getStudent(
        mockReq({ token: TOKENS.create, params: { mssv: MEMBER_MSSV } }),
        detail.res
      );
      assert.equal(detail.captured.statusCode, 200);
      assert.ok(Array.isArray(detail.captured.payload.data?.ren_luyen), 'detail phai giu field ren_luyen');
    }
    console.log('PASSED: thanh vien trong group xem duoc detail + ren_luyen.');

    console.log('--- [Test 5] Nguoi co tag #TTCDS tra cuu tu do -> 200; khong co tag -> 403 ---');
    {
      for (const token of [TOKENS.view, TOKENS.create]) {
        const searchRes = mockRes();
        await TtcdsController.searchStudents(
          mockReq({ token, queryParams: { q: 'nguyen' } }),
          searchRes.res
        );
        assert.equal(searchRes.captured.statusCode, 200);
        assert.equal(searchRes.captured.payload.result, true);

        const studentRes = mockRes();
        await TtcdsController.getStudent(
          mockReq({ token, params: { mssv: OUTSIDER_MSSV } }),
          studentRes.res
        );
        assert.equal(studentRes.captured.statusCode, 200);
        assert.equal(studentRes.captured.payload.data?.ho_so?.mssv, OUTSIDER_MSSV);

        const attRes = mockRes();
        await TtcdsController.getAttendance(
          mockReq({ token, params: { mssv: OUTSIDER_MSSV } }),
          attRes.res
        );
        assert.equal(attRes.captured.statusCode, 200);
        assert.equal(attRes.captured.payload.result, true);
      }

      const deniedSearch = mockRes();
      await TtcdsController.searchStudents(
        mockReq({ token: TOKENS.noTag, queryParams: { q: 'nguyen' } }),
        deniedSearch.res
      );
      assert.equal(deniedSearch.captured.statusCode, 403);
      assert.equal(deniedSearch.captured.payload.result, false);

      const deniedStudent = mockRes();
      await TtcdsController.getStudent(
        mockReq({ token: TOKENS.noTag, params: { mssv: MEMBER_MSSV } }),
        deniedStudent.res
      );
      assert.equal(deniedStudent.captured.statusCode, 403);
      assert.equal(deniedStudent.captured.payload.result, false);

      const deniedAtt = mockRes();
      await TtcdsController.getAttendance(
        mockReq({ token: TOKENS.noTag, params: { mssv: MEMBER_MSSV } }),
        deniedAtt.res
      );
      assert.equal(deniedAtt.captured.statusCode, 403);
      assert.equal(deniedAtt.captured.payload.result, false);
    }
    console.log('PASSED: toan bo nguoi co tag #TTCDS duoc tra cuu; nguoi khong co tag bi 403.');

    console.log('--- [Test 6] PUT permissions level sai -> 400 ---');
    {
      const { res, captured } = mockRes();
      await TtcdsController.setPermission(
        mockReq({ token: TOKENS.sys, body: { mssv: VIEW_MSSV, level: 'admin' } }),
        res
      );
      assert.equal(captured.statusCode, 400);
      assert.equal(captured.payload.result, false);
    }
    console.log('PASSED: level khong hop le bi 400.');

    console.log('--- [Test 7] PUT permissions nguoi thuong -> 403 ---');
    {
      const { res, captured } = mockRes();
      await TtcdsController.setPermission(
        mockReq({ token: TOKENS.view, body: { mssv: VIEW_MSSV, level: 'view' } }),
        res
      );
      assert.equal(captured.statusCode, 403);
      assert.equal(captured.payload.result, false);
    }
    console.log('PASSED: chi system owner duoc cap quyen.');

    console.log('--- [Test 8] search q < 2 ky tu -> 400 ---');
    {
      const { res, captured } = mockRes();
      await TtcdsController.searchStudents(
        mockReq({ token: TOKENS.create, queryParams: { q: 'a' } }),
        res
      );
      assert.equal(captured.statusCode, 400);
      assert.equal(captured.payload.result, false);
    }
    console.log('PASSED: search ngan bi 400.');

    console.log('--- [Test 9] chu group bi ha view DELETE -> 403; system owner DELETE -> ok ---');
    {
      const created = mockRes();
      await TtcdsController.createGroup(
        mockReq({ token: TOKENS.create, body: { name: 'Nhom xoa test', nien_khoa: 'K29' } }),
        created.res
      );
      assert.equal(created.captured.statusCode, 201);
      const doomedId = created.captured.payload.data.id;

      await TtcdsService.setLevel({ mssv: CREATE_MSSV, level: 'view', grantedBy: SYS_MSSV });
      const demoted = mockRes();
      await TtcdsController.deleteGroup(
        mockReq({ token: TOKENS.create, params: { id: doomedId } }),
        demoted.res
      );
      assert.equal(demoted.captured.statusCode, 403);
      assert.equal(demoted.captured.payload.result, false);

      const sysDel = mockRes();
      await TtcdsController.deleteGroup(
        mockReq({ token: TOKENS.sys, params: { id: doomedId } }),
        sysDel.res
      );
      assert.equal(sysDel.captured.statusCode, 200);
      assert.equal(sysDel.captured.payload.deleted, true);
      const gone = await query('SELECT id FROM ttcds_groups WHERE id = $1', [doomedId]);
      assert.equal(gone.rowCount, 0, 'system owner phai xoa duoc group');
      const delAudit = await query(
        "SELECT action FROM ttcds_audit_logs WHERE actor_mssv = $1 AND target_group_id = $2 AND action = 'group.delete'",
        [SYS_MSSV, doomedId]
      );
      assert.equal(delAudit.rowCount, 1, 'deleteGroup phai ghi audit group.delete');

      await TtcdsService.setLevel({ mssv: CREATE_MSSV, level: 'create', grantedBy: SYS_MSSV });
    }
    console.log('PASSED: chu group muc view khong duoc xoa; system owner xoa duoc.');

    console.log('--- [Test 10] GET permissions/audit: sys -> 200, nguoi thuong -> 403 ---');
    {
      const perms = mockRes();
      await TtcdsController.listPermissions(
        mockReq({ token: TOKENS.sys }),
        perms.res
      );
      assert.equal(perms.captured.statusCode, 200);
      assert.equal(perms.captured.payload.result, true);
      assert.ok(Array.isArray(perms.captured.payload.data), 'GET permissions phai tra ve mang');

      const permsDenied = mockRes();
      await TtcdsController.listPermissions(
        mockReq({ token: TOKENS.view }),
        permsDenied.res
      );
      assert.equal(permsDenied.captured.statusCode, 403);

      const auditLogs = mockRes();
      await TtcdsController.listAuditLogs(
        mockReq({ token: TOKENS.sys, queryParams: { limit: '5' } }),
        auditLogs.res
      );
      assert.equal(auditLogs.captured.statusCode, 200);
      assert.equal(auditLogs.captured.payload.result, true);
      assert.ok(Array.isArray(auditLogs.captured.payload.data), 'GET audit phai tra ve mang');
      assert.ok(auditLogs.captured.payload.data.length <= 5, 'limit phai duoc ton trong');

      const auditDenied = mockRes();
      await TtcdsController.listAuditLogs(
        mockReq({ token: TOKENS.view }),
        auditDenied.res
      );
      assert.equal(auditDenied.captured.statusCode, 403);

      const viewGrant = mockRes();
      await TtcdsController.setPermission(
        mockReq({ token: TOKENS.sys, body: { mssv: VIEW_MSSV, level: 'view' } }),
        viewGrant.res
      );
      assert.equal(viewGrant.captured.statusCode, 200);
      const grantAudit = await query(
        "SELECT action FROM ttcds_audit_logs WHERE actor_mssv = $1 AND target_mssv = $2 AND action = 'permission.grant'",
        [SYS_MSSV, VIEW_MSSV]
      );
      assert.ok(grantAudit.rowCount >= 1, 'setPermission level view phai ghi audit permission.grant');
    }
    console.log('PASSED: chi system owner xem duoc permissions/audit.');

    await cleanupTestData();
    console.log('TAT CA BAI KIEM THU TTCDS API DA DAT!');
  } finally {
    PermissionService.can = originalCan;
    PermissionService.isSystemOwner = originalIsSystemOwner;
    TtcdsStudentService.searchStudents = originalSearch;
    TtcdsStudentService.getStudent = originalGetStudent;
    TtcdsStudentService.getAttendance = originalGetAttendance;
    await closeDatabase();
  }
}

await runTtcdsApiTest();
