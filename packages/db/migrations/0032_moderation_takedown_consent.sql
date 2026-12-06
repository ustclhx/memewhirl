CREATE TABLE "content_moderation_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"reason" text NOT NULL,
	"meme_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replay_cleanup_at" timestamp with time zone,
	"replay_object_key" text,
	CONSTRAINT "moderation_reason_valid" CHECK ("content_moderation_log"."reason" in ('approved', 'real_person', 'public_figure', 'intimate', 'adult', 'minor', 'unsure', 'unavailable'))
);
--> statement-breakpoint
CREATE TABLE "takedown_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"target_url" text,
	"description" text,
	"contact_email" text NOT NULL,
	"declaration" boolean NOT NULL,
	"network_hash" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "takedown_report_declaration" CHECK ("takedown_report"."declaration"),
	CONSTRAINT "takedown_report_target" CHECK ("takedown_report"."target_url" is not null or "takedown_report"."description" is not null)
);
--> statement-breakpoint
-- squawk-ignore require-lock-timeout,require-statement-timeout -- reason: 迁移由 scripts/production/migrate.mjs 执行，已统一设置 lock_timeout=5s 与 statement_timeout=15min；user_consent 只有预发测试数据，行数极少
ALTER TABLE "user_consent" DROP CONSTRAINT "user_consent_user_id_version_pk";--> statement-breakpoint
ALTER TABLE "user_consent" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "content_moderation_log" ADD CONSTRAINT "content_moderation_log_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_moderation_log" ADD CONSTRAINT "content_moderation_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "takedown_report" ADD CONSTRAINT "takedown_report_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "moderation_user_cooldown_at_idx" ON "content_moderation_log" USING btree ("user_id","created_at") WHERE "content_moderation_log"."reason" in ('public_figure', 'intimate', 'adult', 'minor', 'unsure');--> statement-breakpoint
CREATE INDEX "moderation_replay_cleanup_idx" ON "content_moderation_log" USING btree ("replay_cleanup_at","id") WHERE "content_moderation_log"."replay_cleanup_at" is not null;--> statement-breakpoint
CREATE INDEX "takedown_report_network_time_idx" ON "takedown_report" USING btree ("network_hash","created_at");--> statement-breakpoint
CREATE INDEX "takedown_report_status_id_idx" ON "takedown_report" USING btree ("status","id");--> statement-breakpoint
-- squawk-ignore constraint-missing-not-valid,disallowed-unique-constraint -- reason: user_consent 只有预发测试数据、生产尚无数据，唯一约束建在空表或极小表上，扫描与锁都很短；按图授权需要 (user_id, version, file_id) 唯一，NULLS NOT DISTINCT 保证条款确认行仍按用户与版本唯一
ALTER TABLE "user_consent" ADD CONSTRAINT "user_consent_user_version_file_key" UNIQUE NULLS NOT DISTINCT("user_id","version","file_id");