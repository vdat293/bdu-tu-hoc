import { isDatabaseConfigured, query } from '../db/database.js';
import { BduService } from './bdu.service.js';
import { NotificationPrefsService } from './notification-prefs.service.js';

function normalizeMssv(value) {
  return String(value || '').trim().toUpperCase();
}

export function serializeScheduleRaw(item, maxLength = 8000) {
  const safeItem = item && typeof item === 'object' ? item : {};
  const full = JSON.stringify(safeItem);
  if (full.length <= maxLength) return full;

  const compact = {
    occurrenceKey: String(safeItem.occurrenceKey || '').slice(0, 500),
    courseCode: String(safeItem.courseCode || '').slice(0, 64),
    courseName: String(safeItem.courseName || '').slice(0, 255),
    date: String(safeItem.date || '').slice(0, 32),
    startTime: String(safeItem.startTime || '').slice(0, 16),
    endTime: String(safeItem.endTime || '').slice(0, 16),
    room: String(safeItem.room || '').slice(0, 120),
    lecturer: String(safeItem.lecturer || '').slice(0, 255),
    weekNumber: safeItem.weekNumber ?? null,
    truncated: true
  };
  const compactJson = JSON.stringify(compact);
  if (compactJson.length <= maxLength) return compactJson;
  return JSON.stringify({
    occurrenceKey: compact.occurrenceKey.slice(0, 200),
    truncated: true
  });
}

// Snapshot lịch học tại lúc user online.
// Chỉ gọi khi đã consent — caller (login / /schedule) phải check trước.
export const ScheduleSnapshotService = {
  async syncFromToken(mssv, token, hocKy = null) {
    const clean = normalizeMssv(mssv);
    if (!clean || !token || !isDatabaseConfigured()) return { skipped: true };
    const prefs = await NotificationPrefsService.get(clean);
    if (!NotificationPrefsService.isConsented(prefs)) return { skipped: true, reason: 'no-consent' };

    const data = await BduService.getSchedule(token, hocKy);
    if (!data?.isRealData || !Array.isArray(data.items)) {
      return { skipped: true, reason: data?.isSessionExpired ? 'session-expired' : 'no-data' };
    }

    const hocKyNum = data.selectedHocKy ? Number.parseInt(data.selectedHocKy, 10) : null;
    const safeHocKy = Number.isInteger(hocKyNum) ? hocKyNum : null;
    const deduped = new Map();
    for (const item of data.items) {
      if (!item?.occurrenceKey || !item?.date || !item?.startTime || !item?.endTime) continue;
      const occurrenceKey = String(item.occurrenceKey).slice(0, 500);
      deduped.set(occurrenceKey, {
        hoc_ky: safeHocKy,
        occurrence_key: occurrenceKey,
        course_code: String(item.courseCode || '').slice(0, 32),
        course_name: String(item.courseName || '').slice(0, 255),
        date: item.date,
        start_time: item.startTime,
        end_time: item.endTime,
        room: String(item.room || '').slice(0, 120),
        lecturer: String(item.lecturer || '').slice(0, 255),
        week_number: item.weekNumber ? Number.parseInt(item.weekNumber, 10) || null : null,
        raw: serializeScheduleRaw(item)
      });
    }
    const records = [...deduped.values()];
    if (records.length > 0) {
      await query(`
        INSERT INTO schedule_snapshots
          (mssv, hoc_ky, occurrence_key, course_code, course_name, date, start_time, end_time, room, lecturer, week_number, raw, synced_at)
        SELECT
          $1,
          item.hoc_ky,
          item.occurrence_key,
          item.course_code,
          item.course_name,
          item.date,
          item.start_time,
          item.end_time,
          item.room,
          item.lecturer,
          item.week_number,
          item.raw::jsonb,
          NOW()
        FROM jsonb_to_recordset($2::jsonb) AS item(
          hoc_ky INT,
          occurrence_key TEXT,
          course_code VARCHAR(32),
          course_name TEXT,
          date DATE,
          start_time VARCHAR(5),
          end_time VARCHAR(5),
          room TEXT,
          lecturer TEXT,
          week_number INT,
          raw TEXT
        )
        ON CONFLICT (mssv, occurrence_key) DO UPDATE SET
          hoc_ky = EXCLUDED.hoc_ky,
          course_code = EXCLUDED.course_code,
          course_name = EXCLUDED.course_name,
          date = EXCLUDED.date,
          start_time = EXCLUDED.start_time,
          end_time = EXCLUDED.end_time,
          room = EXCLUDED.room,
          lecturer = EXCLUDED.lecturer,
          week_number = EXCLUDED.week_number,
          raw = EXCLUDED.raw,
          synced_at = NOW();
      `, [clean, JSON.stringify(records)]);
    }
    return { skipped: false, upserted: records.length, hocKy: hocKyNum };
  },

  // Bot /lich đọc từ đây — không cần token BDU còn sống.
  async upcoming(mssv, limit = 5) {
    const clean = normalizeMssv(mssv);
    if (!clean || !isDatabaseConfigured()) return [];
    const res = await query(`
      SELECT course_code, course_name, date, start_time, end_time, room, lecturer
      FROM schedule_snapshots
      WHERE mssv = $1
        AND (date > CURRENT_DATE OR (date = CURRENT_DATE AND end_time >= TO_CHAR(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI')))
      ORDER BY date ASC, start_time ASC
      LIMIT $2;
    `, [clean, Math.max(1, Math.min(10, Number(limit) || 5))]);
    return res.rows;
  }
};
