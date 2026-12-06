import { expect, it } from 'vitest'
import { memeNetworkHash } from './meme-network.ts'

it('groups canonical, compressed and IPv4-mapped addresses at the correct network boundary', async () => {
  const hash = (ip: string | null) => memeNetworkHash(ip, 'test-fixture')
  const v4 = await hash('192.0.2.7')
  expect(v4).toMatch(/^[0-9a-f]{64}$/)
  expect(await hash('192.0.2.255')).toBe(v4)
  expect(await hash('::ffff:192.0.2.5')).toBe(v4)
  expect(await hash('192.0.3.0')).not.toBe(v4)
  const v6 = await hash('2001:db8::1')
  expect(await hash('2001:0DB8:0:0:ffff:ffff:ffff:ffff')).toBe(v6)
  expect(await hash('2001:db8:0:1::')).not.toBe(v6)
  expect(await memeNetworkHash('2001:db8::1', 'other-fixture')).not.toBe(v6)
  expect(await hash(null)).toBeNull()
  expect(await hash('unknown')).toBeNull()
  expect(await hash('2001:db8:::')).toBeNull()
})
