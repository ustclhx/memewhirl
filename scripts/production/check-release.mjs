import { isMain } from '../lib/is-main.mjs'
import {
  checkCi,
  ciRunsViaGh,
  isOnMainViaGit,
  policyEnv,
  runSucceeded,
  workflowRunsViaGh,
} from './release-policy.mjs'

/**
 * 生产发布前置校验（production-deployment spec）：被发布的提交必须在 main 历史上，
 * 且该完整 SHA 有成功的 staging 与 main push CI 运行。CI 仅允许共享策略声明的绕过。
 * 只输出结论，不输出 API 响应正文。
 */
export async function checkRelease(
  sha,
  { isOnMain, stagingRuns, write = console.error, ...policy },
) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) {
    write('release check: expected a full 40-character commit SHA')
    return 1
  }
  if (!(await isOnMain(sha))) {
    write(`release check: ${sha} is not on main`)
    return 1
  }
  const runs = await stagingRuns(sha)
  const ok = runs.some((run) => run.head_sha === sha && runSucceeded(run))
  if (!ok) {
    write(`release check: ${sha} has no successful Deploy staging run`)
    return 1
  }
  write(`release check: ${sha} is on main and was deployed to staging`)
  return checkCi(sha, { ...policy, write })
}

/** 按提交过滤、逐页读完，不用 status=success 筛选（见 release-policy.mjs ciRunsPath） */
export function stagingRunsPath(repo, sha) {
  return `repos/${repo}/actions/workflows/deploy-staging.yml/runs?head_sha=${sha}&per_page=100`
}

async function stagingRunsViaGh(sha) {
  const repo = process.env.GITHUB_REPOSITORY
  if (!repo) throw new Error('GITHUB_REPOSITORY is required')
  return workflowRunsViaGh(stagingRunsPath(repo, sha))
}

if (isMain(import.meta.url)) {
  process.exitCode = await checkRelease(process.argv[2], {
    isOnMain: isOnMainViaGit,
    stagingRuns: stagingRunsViaGh,
    ciRuns: ciRunsViaGh,
    ...policyEnv(),
  })
}
