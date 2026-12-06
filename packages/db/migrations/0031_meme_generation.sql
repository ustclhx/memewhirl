-- rollback-safe: 只新增表、索引与可空列（priority 有默认值 paid），旧版本应用的任务与文件写入格式照常可用，回退应用版本无需改库
CREATE TABLE "user_consent" (
	"user_id" uuid NOT NULL,
	"version" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_consent_user_id_version_pk" PRIMARY KEY("user_id","version")
);
--> statement-breakpoint
CREATE TABLE "free_generation_usage" (
	"day" date NOT NULL,
	"scope_key" text NOT NULL,
	-- squawk-ignore prefer-bigint-over-int -- reason: 每天每个网段或全站的免费生成次数，量级远小于 int 上限，与其他每日计数一致
	"count" integer NOT NULL,
	CONSTRAINT "free_generation_usage_day_scope_key_pk" PRIMARY KEY("day","scope_key")
);
--> statement-breakpoint
CREATE TABLE "signup_bonus_ip_claim" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"net_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- squawk-ignore require-lock-timeout,require-statement-timeout -- reason: 迁移由 scripts/production/migrate.mjs 执行，已统一设置 lock_timeout=5s 与 statement_timeout=15min；加带常量默认值的列在 PG11+ 不重写表
ALTER TABLE "ai_task" ADD COLUMN "priority" text DEFAULT 'paid' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_task" ADD COLUMN "meme_id" text;--> statement-breakpoint
ALTER TABLE "file" ADD COLUMN "review_status" text;--> statement-breakpoint
ALTER TABLE "user_consent" ADD CONSTRAINT "user_consent_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signup_bonus_ip_claim_net_time_idx" ON "signup_bonus_ip_claim" USING btree ("net_hash","created_at");--> statement-breakpoint
-- squawk-ignore require-concurrent-index-creation -- reason: drizzle 迁移在事务内执行无法 CONCURRENTLY；部分索引只覆盖排队中的免费任务，新列全为默认值 paid，索引为空
CREATE INDEX "ai_task_free_queue_idx" ON "ai_task" USING btree ("created_at","id") WHERE "ai_task"."status" = 'queued' and "ai_task"."priority" = 'free';--> statement-breakpoint
-- squawk-ignore require-concurrent-index-creation -- reason: drizzle 迁移在事务内执行无法 CONCURRENTLY；部分索引只覆盖梗任务，新列 meme_id 全为空，索引为空
CREATE INDEX "ai_task_meme_queue_idx" ON "ai_task" USING btree ("status","created_at","id") WHERE "ai_task"."meme_id" is not null;--> statement-breakpoint
-- squawk-ignore require-concurrent-index-creation -- reason: drizzle 迁移在事务内执行无法 CONCURRENTLY；file 表在当前环境规模很小（预发为测试数据），构建只扫描一次
CREATE INDEX "file_source_task_id_idx" ON "file" USING btree ("source_task_id");--> statement-breakpoint
-- squawk-ignore constraint-missing-not-valid -- reason: 约束只涉及本迁移新增、全为默认值 paid 的列，校验对已有行恒为真
ALTER TABLE "ai_task" ADD CONSTRAINT "ai_task_priority_valid" CHECK ("ai_task"."priority" in ('paid', 'free'));