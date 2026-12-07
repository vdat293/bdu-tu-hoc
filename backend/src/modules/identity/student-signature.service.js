/**
 * Quản lý chữ ký tay dạng vector của sinh viên trên PostgreSQL (`student_signatures`).
 * Mỗi sinh viên chỉ được đọc / ghi / xóa chữ ký của chính mình (xác thực MSSV ở controller).
 */

import { isDatabaseConfigured, query, transaction } from '../../db/database.js';
import { sanitizeSignaturePayload } from '../../utils/signature-validator.js';

function normalizeMssv(value) {
  return String(value || '').trim().toUpperCase();
}

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export const StudentSignatureService = {
  async getSignature(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) throw httpError('Thiếu mã số sinh viên.', 401);
    if (!isDatabaseConfigured()) {
      return { exists: false, signature: null, updated_at: null, persisted: false };
    }

    const res = await query(
      `SELECT signature_data, pen_style, stroke_width, point_count, updated_at
         FROM student_signatures
        WHERE mssv = $1
        LIMIT 1`,
      [cleanMssv]
    );

    if (!res.rowCount) {
      return { exists: false, signature: null, updated_at: null, persisted: true };
    }

    const row = res.rows[0];
    const data = row.signature_data && typeof row.signature_data === 'object'
      ? {
          ...row.signature_data,
          penStyle: row.pen_style || row.signature_data.penStyle || 'gold-foil',
          strokeWidth: Number(row.stroke_width || row.signature_data.strokeWidth || 3.5)
        }
      : null;

    return {
      exists: Boolean(data),
      signature: data,
      point_count: Number(row.point_count || 0),
      updated_at: row.updated_at || null,
      persisted: true
    };
  },

  async saveSignature(mssv, rawPayload) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) throw httpError('Thiếu mã số sinh viên.', 401);

    const validated = sanitizeSignaturePayload(rawPayload);
    if (!validated) {
      throw httpError('Dữ liệu chữ ký không hợp lệ hoặc vượt quá giới hạn cho phép.', 400);
    }

    const { signature, pointCount } = validated;

    if (!isDatabaseConfigured()) {
      return {
        exists: true,
        signature,
        point_count: pointCount,
        updated_at: new Date().toISOString(),
        persisted: false
      };
    }

    const saved = await transaction(async (client) => {
      await client.query(
        `INSERT INTO students (mssv, is_active, created_at, updated_at)
         VALUES ($1, TRUE, NOW(), NOW())
         ON CONFLICT (mssv) DO NOTHING`,
        [cleanMssv]
      );

      const upsert = await client.query(
        `INSERT INTO student_signatures (mssv, signature_data, pen_style, stroke_width, point_count, created_at, updated_at)
         VALUES ($1, $2::jsonb, $3, $4, $5, NOW(), NOW())
         ON CONFLICT (mssv) DO UPDATE SET
           signature_data = EXCLUDED.signature_data,
           pen_style = EXCLUDED.pen_style,
           stroke_width = EXCLUDED.stroke_width,
           point_count = EXCLUDED.point_count,
           updated_at = NOW()
         RETURNING signature_data, pen_style, stroke_width, point_count, updated_at`,
        [cleanMssv, JSON.stringify(signature), signature.penStyle, signature.strokeWidth, pointCount]
      );

      return upsert.rows[0];
    });

    return {
      exists: true,
      signature: saved.signature_data,
      point_count: Number(saved.point_count || pointCount),
      updated_at: saved.updated_at,
      persisted: true
    };
  },

  async deleteSignature(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) throw httpError('Thiếu mã số sinh viên.', 401);
    if (!isDatabaseConfigured()) {
      return { deleted: false, persisted: false };
    }

    const res = await query('DELETE FROM student_signatures WHERE mssv = $1', [cleanMssv]);
    return { deleted: res.rowCount > 0, persisted: true };
  }
};
