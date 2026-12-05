-- Migration 080: Add missing hot-path query indexes & drop strictly redundant indexes.
-- Note: migration-ledger.mjs runs each file inside a transaction, so CONCURRENTLY is omitted.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. confession_mentions: comment_id batch lookup (community.service.js attachMentionsToComments)
CREATE INDEX IF NOT EXISTS confession_mentions_comment_idx
  ON confession_mentions (comment_id)
  WHERE comment_id IS NOT NULL;

-- 2. community_posts: partial feed indexes + JSONB attachment lookup (media-cleanup.service.js)
CREATE INDEX IF NOT EXISTS community_posts_active_category_created_idx
  ON community_posts (category, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS community_posts_active_author_created_idx
  ON community_posts (author_mssv, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS community_posts_active_attachments_gin_idx
  ON community_posts USING GIN (attachments jsonb_path_ops)
  WHERE deleted_at IS NULL;

-- 3. community_post_comments: JSONB attachment reference check (media-cleanup.service.js)
CREATE INDEX IF NOT EXISTS community_post_comments_active_attachments_gin_idx
  ON community_post_comments USING GIN (attachments jsonb_path_ops)
  WHERE deleted_at IS NULL;

-- 4. community_poll_votes: option vote count + viewer vote join (community.service.js)
CREATE INDEX IF NOT EXISTS community_poll_votes_option_mssv_idx
  ON community_poll_votes (option_id, mssv);

-- 5. students: active ordering (admin visited students) + @mention autocomplete ILIKE
CREATE INDEX IF NOT EXISTS students_active_last_login_idx
  ON students (last_login_at DESC NULLS LAST, mssv ASC)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS students_active_full_name_trgm_idx
  ON students USING GIN (full_name gin_trgm_ops)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS students_active_mssv_trgm_idx
  ON students USING GIN (mssv gin_trgm_ops)
  WHERE is_active = TRUE;

-- 6. academic_rankings: cohort leaderboard scoping (academic-ranking.service.js)
CREATE INDEX IF NOT EXISTS academic_rankings_run_cohort_idx
  ON academic_rankings (sync_run_id, cohort);

-- 7. notifications: paginated list without is_read filter (notification.service.js)
CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx
  ON notifications (recipient_mssv, created_at DESC);

-- 8. notification_outbox: per-channel pending pollers (mailer + discord-bot) & broadcast history
CREATE INDEX IF NOT EXISTS notification_outbox_pending_channel_idx
  ON notification_outbox (channel, scheduled_for ASC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS notification_outbox_broadcast_idx
  ON notification_outbox (occurrence_key, created_at DESC)
  WHERE channel = 'discord' AND type = 'broadcast';

-- 9. student_notification_prefs & discord link/oauth cleanup
CREATE INDEX IF NOT EXISTS student_notification_prefs_discord_idx
  ON student_notification_prefs (discord_user_id)
  WHERE discord_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS discord_link_codes_mssv_idx
  ON discord_link_codes (mssv);

CREATE INDEX IF NOT EXISTS discord_oauth_states_mssv_idx
  ON discord_oauth_states (mssv);

-- 10. schedule_snapshots: date-first batch lookup for daily reminder digests
CREATE INDEX IF NOT EXISTS schedule_snapshots_date_mssv_idx
  ON schedule_snapshots (date, mssv, start_time);

-- 11. enrollment_runs: partial index for active/stale run sweeps (priority-store.js)
CREATE INDEX IF NOT EXISTS enrollment_runs_active_status_idx
  ON enrollment_runs (created_at ASC)
  WHERE status IN ('scheduled', 'running');

-- 12. identity grants & global audit timeline (identity-admin.service.js)
CREATE INDEX IF NOT EXISTS identity_entitlement_grants_item_idx
  ON identity_entitlement_grants (item_id);

CREATE INDEX IF NOT EXISTS identity_entitlement_audit_created_idx
  ON identity_entitlement_audit (created_at DESC);

CREATE INDEX IF NOT EXISTS student_avatar_override_audit_created_idx
  ON student_avatar_override_audit (created_at DESC);

-- 13. game_rooms: creator OR branch in listRooms (entertainment-game.service.js)
CREATE INDEX IF NOT EXISTS game_rooms_active_creator_idx
  ON game_rooms (created_by_mssv, created_at DESC)
  WHERE status IN ('waiting', 'active');

-- 14. ODP warehouse search & participant lookups (ttcds-student.service.js)
CREATE INDEX IF NOT EXISTS odp_sinh_vien_ten_trgm_idx
  ON odp_sinh_vien USING GIN (ten_day_du gin_trgm_ops);

CREATE INDEX IF NOT EXISTS odp_sinh_vien_mssv_text_idx
  ON odp_sinh_vien ((mssv::text) text_pattern_ops);

CREATE INDEX IF NOT EXISTS odp_thoi_khoa_bieu_dssv_trgm_idx
  ON odp_thoi_khoa_bieu USING GIN (danh_sach_sv gin_trgm_ops);

CREATE INDEX IF NOT EXISTS odp_su_kien_dssv_trgm_idx
  ON odp_su_kien USING GIN (danh_sach_sv gin_trgm_ops);

-- 15. Drop strictly redundant indexes (100% covered by PK/UNIQUE/wider composite with identical leading col & predicate)
DROP INDEX IF EXISTS idx_traffic_logs_mssv;             -- covered by idx_traffic_logs_mssv_created (047)
DROP INDEX IF EXISTS odp_bang_diem_mssv_idx;            -- covered by PK (mssv, nkhk, ma_nhom) (059)
DROP INDEX IF EXISTS odp_diem_danh_mssv_idx;            -- covered by UNIQUE odp_diem_danh_key_idx (mssv, ...) (059)
DROP INDEX IF EXISTS student_clans_mssv_idx;            -- covered by UNIQUE (mssv, clan_id) (002)
DROP INDEX IF EXISTS community_post_likes_post_idx;     -- covered by UNIQUE (post_id, mssv) (003)
DROP INDEX IF EXISTS course_post_likes_post_idx;        -- covered by UNIQUE (post_id, mssv) (005)
DROP INDEX IF EXISTS community_poll_votes_poll_id_idx;  -- covered by UNIQUE (poll_id, mssv) (009)
DROP INDEX IF EXISTS clan_role_labels_clan_idx;         -- covered by PK (clan_id, role_key) (032)
DROP INDEX IF EXISTS game_room_moves_room_idx;          -- covered by UNIQUE (room_id, move_number) (026)
DROP INDEX IF EXISTS confession_mentions_post_idx;      -- covered by UNIQUE (post_id, comment_id, mentioned_mssv) (031)
