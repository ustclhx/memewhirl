#!/usr/bin/env -S node --experimental-strip-types
import { parseArgs } from 'node:util'
import { createDb } from '@memewhirl/db'
import { readLocalEnv } from '@memewhirl/db/worktree-env'
import { seedCatalog } from '../src/catalog.ts'

const { values } = parseArgs({ options: { 'enable-new-prices': { type: 'boolean' } } })
const enableNewPrices = values['enable-new-prices'] ?? false
const url = readLocalEnv('CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE')
if (!url) throw new Error('Missing local billing database URL')
const db = createDb({ connectionString: url })
try {
  await seedCatalog(db, { enableNewPrices })
  console.log(
    enableNewPrices
      ? 'Seeded MemeWhirl credit packs. Any new prices on active packs are enabled.'
      : 'Seeded MemeWhirl credit packs. Any new prices are inactive.',
    'Existing prices kept their current status. Sync provider mappings before accepting provider payments.',
  )
} finally {
  await db.$client.end()
}
