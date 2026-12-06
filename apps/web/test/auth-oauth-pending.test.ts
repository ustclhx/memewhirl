import { env } from 'cloudflare:workers'
import { createAuth, parseAuthEnv } from '@memewhirl/auth'
import { defineTemplateConfig } from '@memewhirl/config'
import { createDb } from '@memewhirl/db'
import { newId } from '@memewhirl/shared'
import { afterAll, describe, expect, it } from 'vitest'

// 预发谷歌凭据待建（AUTH_OAUTH_PENDING=google）时：认证服务能建起来，邮箱注册直接进入个人空间。
// 对应 #2 审查第 2 轮第 1 条：入口校验认得标记，但 createAuth 二次解析曾把谷歌凭据当必填而 500。

const APP_URL = 'http://localhost:3000'
const EMAIL_DOMAIN = `${newId()}.oauth-pending-test.example`

afterAll(async () => {
  const sql = createDb(env.HYPERDRIVE).$client
  const users = await sql<
    { id: string }[]
  >`select id from "user" where email like ${`%@${EMAIL_DOMAIN}`}`
  const ids = users.map((u) => u.id)
  await sql`delete from verification where identifier like ${`%@${EMAIL_DOMAIN}%`} or value like ${`%@${EMAIL_DOMAIN}%`}`
  if (ids.length === 0) return
  await sql`delete from verification where value in ${sql(ids)}`
  await sql`delete from session where user_id in ${sql(ids)}`
  const orgs = (
    await sql<
      { id: string }[]
    >`select organization_id as id from member where user_id in ${sql(ids)}`
  ).map((row) => row.id)
  // 成员审计只追加，测试夹具由 migrator 清理审计外键（同 auth-email.test.ts）
  await createDb(env.HYPERDRIVE_MIGRATOR)
    .$client`delete from audit_log where actor_user_id in ${sql(ids)} or workspace_id in ${sql([...ids, ...orgs])}`
  await sql`delete from member where user_id in ${sql(ids)}`
  if (orgs.length) await sql`delete from organization where id in ${sql(orgs)}`
  await sql`delete from account where user_id in ${sql(ids)}`
  await sql`delete from "user" where id in ${sql(ids)}`
})

describe('谷歌凭据待建时的邮箱注册', () => {
  it('不配谷歌凭据也能注册，并自动建好个人空间', async () => {
    const db = createDb(env.HYPERDRIVE)
    const config = defineTemplateConfig({
      app: { name: 'TestApp', url: APP_URL, supportEmail: 'support@example.test' },
      auth: { oauth: ['google'], turnstile: false },
    })
    // 与 apps/web/src/server.ts 相同：先校验得到配置，再交给认证服务（认证服务内部会二次解析）
    const vars = parseAuthEnv(
      {
        BETTER_AUTH_SECRET: 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
        APP_URL,
        AUTH_OAUTH_PENDING: 'google',
      },
      config,
    )
    const auth = createAuth(vars, db, { config, sendEmail: async () => {} })
    const email = `pending-${newId()}@${EMAIL_DOMAIN}`
    const response = await auth.handler(
      new Request(`${APP_URL}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL },
        body: JSON.stringify({ email, password: 'correct-horse-battery-staple', name: 'Pending' }),
      }),
    )
    expect(response.status).toBe(200)
    const rows = await db.$client`
      select o.is_personal from member m
      join "user" u on u.id = m.user_id
      join organization o on o.id = m.organization_id
      where u.email = ${email}`
    expect(rows.map((row) => row.is_personal)).toEqual([true])
  })
})
