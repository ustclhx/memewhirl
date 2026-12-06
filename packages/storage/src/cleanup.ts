import { WORKSPACE_RETENTION_DAYS } from '@memewhirl/auth'
import {
  bulkJobFloorSql,
  contentModerationLog,
  type Database,
  file,
  probeBulkJob,
  scoped,
} from '@memewhirl/db'
import {
  BULK_JOB_TIME_FLOOR,
  type BulkJobOutcome,
  bulkJobOutcome,
  bulkJobSkipped,
  checkBulkJobTime,
  cutoffBefore,
} from '@memewhirl/shared/bulk-job'
import { log } from '@memewhirl/shared/log'
import { eq, inArray, sql } from 'drizzle-orm'
import type { Storage } from './storage.ts'

const INPUT_RETENTION_MS = 24 * 60 * 60 * 1000
const PENDING_RETENTION_MS = 60 * 60 * 1000
/** 最小保留期：保留期常量被误改时整轮不执行（add-ops-safeguards D3） */
const PENDING_MIN_RETENTION_MS = 10 * 60 * 1000
const WORKSPACE_MIN_RETENTION_MS = 86_400_000
/** 每轮上限（add-ops-safeguards D2）：空间数与对象删除数，先到为准；剩余留到下一轮 */
export const FILES_CLEANUP_WORKSPACE_CAP = 20
export const FILES_CLEANUP_OBJECT_CAP = 500

export interface FilesCleanupOptions {
  /** 应用时钟，只与数据库时钟对照；截止时间以数据库时钟计算 */
  readonly now?: Date
  /** 以下仅供测试替换常量，验证误配时整轮不执行 */
  readonly inputRetentionMs?: number
  readonly pendingRetentionMs?: number
  readonly workspaceRetentionDays?: number
  readonly workspaceCap?: number
  readonly objectCap?: number
  /**
   * 仅供测试：把候选空间收窄到给定 id。并行运行的测试文件共用一个库，不限范围的清理会处理
   * 别的用例刚准备好的文件、让双方断言互相干扰。生产调用（jobs 的 cron）不传此选项。
   * 区间外探测与时钟检查仍按全库计算。传入时只会少选空间：
   * 后续读取与对象删除都只在候选空间内进行，不会删除范围外的对象。
   * 测试中的调用必须传入（scripts/check-cleanup-scope.mjs 检查）。
   */
  readonly workspaceIds?: readonly string[]
}

/**
 * 清理未确认上传、过期输入图、被拦上传的重放对象、过期空间文件与废弃产出；删除失败留到下轮。
 * 每轮最多 20 个空间、500 个对象，空间按最早到期的文件排序；只处理时间在下限与数据库当前时间之间的行。
 */
export async function cleanupFiles(
  db: Database,
  bucket: Pick<Storage, 'delete'>,
  options: FilesCleanupOptions = {},
): Promise<{ deleted: number; failed: number; guard: BulkJobOutcome }> {
  const workspaceCap = options.workspaceCap ?? FILES_CLEANUP_WORKSPACE_CAP
  const objectCap = options.objectCap ?? FILES_CLEANUP_OBJECT_CAP
  const pendingRetentionMs = options.pendingRetentionMs ?? PENDING_RETENTION_MS
  const inputRetentionMs = options.inputRetentionMs ?? INPUT_RETENTION_MS
  const workspaceRetentionMs =
    (options.workspaceRetentionDays ?? WORKSPACE_RETENTION_DAYS) * 86_400_000
  // 区间外的候选：时间早于下限，或废弃产出的删除时间在未来；只计数告警，不删除
  const { dbNow, outOfRange } = await probeBulkJob(
    db,
    sql`select (select count(*) from file f join organization o on o.id=f.workspace_id
      where (f.status='pending' and f.created_at<${bulkJobFloorSql})
        or (f.purpose='upload' and f.status='ready' and f.mime like 'image/%'
          and (f.created_at<${bulkJobFloorSql} or f.created_at>now()))
        or o.deleted_at<${bulkJobFloorSql}
        or (f.purpose='ai_output' and f.status='ready' and f.deleted_at is not null
          and (f.deleted_at<${bulkJobFloorSql} or f.deleted_at>now())))
      + (select count(*) from content_moderation_log
          where stage='upload' and reason<>'approved' and replay_cleanup_at<${bulkJobFloorSql})`,
  )
  const inputBefore = cutoffBefore(dbNow, inputRetentionMs)
  const pendingBefore = cutoffBefore(dbNow, pendingRetentionMs)
  const workspaceBefore = cutoffBefore(dbNow, workspaceRetentionMs)
  const verdict = checkBulkJobTime({
    appNow: options.now ?? new Date(),
    dbNow,
    cutoffs: [
      { at: inputBefore, minRetentionMs: 86_400_000 },
      { at: pendingBefore, minRetentionMs: PENDING_MIN_RETENTION_MS },
      { at: workspaceBefore, minRetentionMs: WORKSPACE_MIN_RETENTION_MS },
    ],
  })
  if (!verdict.ok) return { deleted: 0, failed: 0, guard: bulkJobSkipped(verdict.reason) }
  const floor = BULK_JOB_TIME_FLOOR.toISOString()
  const now = dbNow.toISOString()
  // 备用模型会给同一个文件参数改名。只检查快照中标记为文件的参数，提示词等字符串不算引用。
  const activeReference = sql`exists (
    select 1 from ai_task t
    cross join lateral jsonb_array_elements(jsonb_build_array(t.input)
      || coalesce(t.input #> '{failover,candidates}', '[]'::jsonb)) attempt
    cross join lateral jsonb_array_elements_text(attempt->'fileParams') field_name
    where t.workspace_id=file.workspace_id and t.status in ('queued','running')
      and lower(attempt->'params'->>field_name)=file.id::text)`
  const inputImage = sql`file.purpose='upload' and file.status='ready' and file.mime like 'image/%'`
  // 初选空间和加锁后复查使用同一份候选规则。least 忽略空值，返回每个文件最先满足的到期时刻。
  const candidates = (tenant?: ReturnType<typeof scoped>) => sql`
    select file.id, file.workspace_id, file.r2_key, file.created_at, false as replay,
      least(
        case when o.deleted_at>=${floor} and o.deleted_at<=${workspaceBefore.toISOString()}
          then o.deleted_at+${workspaceRetentionMs}*interval '1 millisecond' end,
        case when file.status='pending' and file.created_at>=${floor} and file.created_at<${pendingBefore.toISOString()}
          then file.created_at+${pendingRetentionMs}*interval '1 millisecond' end,
        case when ${inputImage} and file.created_at>=${floor} and file.created_at<${inputBefore.toISOString()}
          then file.created_at+${inputRetentionMs}*interval '1 millisecond' end,
        case when file.purpose='ai_output' and file.status='ready' and file.deleted_at>=${floor} and file.deleted_at<=${now}
          then file.deleted_at end
      ) as due_at
    from file join organization o on o.id=file.workspace_id
    where ${tenant?.filter(file) ?? sql`true`}
      and not exists(select 1 from studio_work w where w.file_id=file.id)
      and not ((${inputImage}) and (file.created_at<${floor} or file.created_at>${now} or ${activeReference}))
    union all
    select id, workspace_id, coalesce(replay_object_key, 'ws/' || workspace_id || '/' || id),
      created_at, true, replay_cleanup_at
    from content_moderation_log
    where ${tenant?.filter(contentModerationLog) ?? sql`true`} and stage='upload' and reason<>'approved'
      and replay_cleanup_at>=${floor} and replay_cleanup_at<=${now}`
  const { workspaceIds } = options
  const scope = workspaceIds ? sql` and ${inArray(sql`workspace_id`, [...workspaceIds])}` : sql``
  const workspaces = await db.execute<{ workspace_id: string }>(
    sql`select workspace_id from (${candidates()}) candidates
      where due_at is not null${scope}
      group by workspace_id order by min(due_at), workspace_id limit ${workspaceCap}`,
  )
  let deleted = 0
  let failed = 0
  let attempted = 0
  for (const { workspace_id: workspaceId } of workspaces) {
    if (attempted >= objectCap) break
    const limit = objectCap - attempted
    const result = await db.transaction(async (tx) => {
      // 提交任务、上传确认、空间恢复均持同一空间锁。锁内重新读取，防止初选后新增引用。
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`ws:${workspaceId}`},0))`,
      )
      const tenant = scoped(tx, workspaceId)
      const files = await tx.execute<{ id: string; r2_key: string; replay: boolean }>(
        sql`select id, r2_key, replay from (${candidates(tenant)}) candidates
          where due_at is not null order by due_at, created_at, id limit ${limit}`,
      )
      let deleted = 0
      let failed = 0
      for (const candidate of files) {
        try {
          await bucket.delete(candidate.r2_key)
        } catch {
          failed++
          log.warn('storage.cleanup.object_failed', { workspaceId, fileId: candidate.id })
          continue
        }
        // R2 删除幂等；数据库提交失败时仍有重试记录。暂存键回收后仍保留审核结果。
        if (candidate.replay)
          await tenant.updateById(contentModerationLog, candidate.id, {
            replayCleanupAt: null,
            replayObjectKey: null,
          })
        else await tenant.delete(file, eq(file.id, candidate.id))
        deleted++
      }
      return { deleted, failed, attempted: files.length }
    })
    deleted += result.deleted
    failed += result.failed
    attempted += result.attempted
  }
  return {
    deleted,
    failed,
    guard: bulkJobOutcome({
      processed: attempted,
      cap: objectCap,
      capReached: attempted >= objectCap || workspaces.length >= workspaceCap,
      outOfRange,
    }),
  }
}
