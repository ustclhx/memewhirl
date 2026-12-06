import { createHmac } from 'node:crypto'
import { isIP } from 'node:net'

/** IPv4 同一 /24、IPv6 同一 /64 共享额度。只接受运行时已确认的客户端地址。 */
export function reportNetworkHash(ip: string | null, secret: string): string | null {
  if (!ip) return null
  let network: string
  const family = isIP(ip)
  if (family === 4) {
    network = ip.split('.').slice(0, 3).join('.')
  } else if (family === 6 && !ip.includes('%')) {
    const canonical = new URL(`http://[${ip}]`).hostname.slice(1, -1)
    const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical)
    if (mapped?.[1] && mapped[2]) {
      const high = Number.parseInt(mapped[1], 16)
      network = [high >> 8, high & 255, Number.parseInt(mapped[2], 16) >> 8].join('.')
    } else {
      const [head, tail] = canonical.split('::')
      const prefix = head ? head.split(':') : []
      const suffix = tail ? tail.split(':') : []
      network = [...prefix, ...Array(8 - prefix.length - suffix.length).fill('0'), ...suffix]
        .slice(0, 4)
        .join(':')
    }
  } else return null
  return createHmac('sha256', secret).update(`takedown:network:${network}`).digest('hex')
}
