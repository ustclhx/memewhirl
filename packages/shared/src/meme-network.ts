// 免费生成和注册赠送使用相同的 IPv4 /24 或 IPv6 /64 标识。来源由运行时可信入口解析。
function networkPrefix(ip: string): string | null {
  if (!ip.includes(':')) {
    const octets = ip.split('.')
    if (
      octets.length !== 4 ||
      !octets.every((octet) => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) < 256)
    )
      return null
    return `v4:${octets.slice(0, 3).join('.')}`
  }

  if (!/^[a-f0-9:.]+$/i.test(ip)) return null
  let address: string
  try {
    address = new URL(`http://[${ip}]/`).hostname.slice(1, -1)
  } catch {
    return null
  }
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(address)
  if (mapped) {
    const high = Number.parseInt(mapped[1] as string, 16)
    const low = Number.parseInt(mapped[2] as string, 16)
    return `v4:${high >> 8}.${high & 255}.${low >> 8}`
  }
  const [before = '', after] = address.split('::')
  const left = before ? before.split(':') : []
  const right = after ? after.split(':') : []
  const words = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right]
  return `v6:${words.slice(0, 4).join(':')}`
}

export async function memeNetworkHash(
  clientIp: string | null | undefined,
  authSecret: string | undefined,
): Promise<string | null> {
  const prefix = clientIp && networkPrefix(clientIp)
  if (!prefix || !authSecret) return null
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`memewhirl:meme-network:v1:${authSecret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(prefix))
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  )
}
