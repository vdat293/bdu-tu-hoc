# Tầng Database — PostgreSQL 16

Thư mục này chứa toàn bộ định nghĩa lược đồ và công cụ khởi tạo cho tầng cơ sở dữ liệu PostgreSQL của **BDU Tự Học**.

## Cấu trúc

- `migrations/`: Chuỗi SQL migration tuần tự (`001_academic_rankings.sql` trở đi). Mọi migration mới đều thêm tiếp vào đây; không sửa hoặc xóa các file đã áp dụng lên production để bảo toàn migration ledger (`schema_migrations`).
  - `063_killer_sudoku_progress.sql` được giữ nguyên trong lịch sử ledger dù tính năng `/killer-sudoku` đã được gỡ bỏ ở tầng ứng dụng.
- `init/`: Chứa các script `.sql` / `.sh` tùy chọn khi dựng mới hoàn toàn một cụm PostgreSQL (có thể mount vào `/docker-entrypoint-initdb.d`).

## Vận hành & Phân quyền (Role Separation)

Trên môi trường production, nên tách 3 role riêng biệt:
1. **Runtime role (`DATABASE_URL`)**: chỉ có quyền `SELECT`, `INSERT`, `UPDATE`, `DELETE` trên các bảng nghiệp vụ; không có quyền DDL (`CREATE`/`DROP`/`ALTER`).
2. **Migration role (`MIGRATION_DATABASE_URL`)**: được dùng riêng khi chạy `npm run db:migrate` (hoặc `MIGRATIONS_DIR=... node backend/scripts/migrate.js`) trong bước deploy.
3. **Backup role (`BACKUP_DATABASE_URL`)**: chỉ đọc (`pg_dump`), phục vụ service `bdu-db-backup` hoặc thao tác backup trước deploy (`npm run db:backup -- --pre-deploy`).

## Lệnh thường dùng

```bash
# Chạy migration (từ repo root hoặc container backend)
npm run db:migrate

# Xem fingerprint schema ở môi trường disposable/maintenance
npm run db:migration:fingerprint

# Sao lưu trước deploy & kiểm thử khôi phục (restore drill)
npm run db:backup -- --pre-deploy
npm run db:backup:verify
```
