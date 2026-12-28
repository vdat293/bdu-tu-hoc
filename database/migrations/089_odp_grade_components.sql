-- K1 và T1 có thể là điểm số hoặc mã do trường cấp (VT, MT, HT).
-- Giữ diem_hp dạng số cho các truy vấn học vụ, lưu riêng mã khi không có điểm số.
ALTER TABLE odp_bang_diem
  ADD COLUMN IF NOT EXISTS diem_giua_ky TEXT,
  ADD COLUMN IF NOT EXISTS diem_cuoi_ky TEXT,
  ADD COLUMN IF NOT EXISTS ma_diem_hp TEXT;
