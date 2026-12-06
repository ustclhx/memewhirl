// 梗落地页的构建期分享图（1200×630），按设计师模板（私有设计稿 og/：README.md、og-dance.html、og-hug.html）：
// 近黑底；左上站名（Anton 34）加黄绿标签；标题 Anton 148、行高 0.96、两行（任一行超过 9 个字母降到 128）；
// 底部一句 Archivo 500、34 号、说明色；右侧配图带 4px 黄绿描边与「AI GENERATED」标注。
// 竖版配图按 og-dance 的摆法（宽 282，9:16），横版按 og-hug 的摆法（宽 420，4:3，歪 3 度）。
// 只在 Node 构建期运行（satori 不读 CSS 变量），颜色取品牌层 brand.css 的同名值。
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'cf-workers-og/node'
import type { MemePublic } from '../src/features/memes/types.ts'

const brand = {
  stage: '#0c0c10',
  stageForeground: '#f5f5f0',
  stageMuted: '#b4b4bd',
  lime: '#c8ff3d',
  scrim: 'rgba(12,12,16,0.72)',
  tile: '#24242d',
}

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

/** 读取 JPEG / PNG 的像素尺寸，用来选竖版或横版摆法 */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // PNG：IHDR 固定在第 16 字节
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24)
    return { width: view.getUint32(16), height: view.getUint32(20) }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null
    const marker = bytes[offset + 1] ?? 0
    const length = view.getUint16(offset + 2)
    // SOF0–SOF15（不含 DHT C4、JPG C8、DAC CC）记录尺寸
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) }
    offset += 2 + length
  }
  return null
}

// Anton 大写字母平均宽约 0.52em、Archivo 500 约 0.5em：按可用宽度估算，标题最大 148（超长降到 128 以下），
// 底部一句保持一行（最大 34，最小 26）。横版配图更宽，标题与一句话的可用宽度更窄。
function titleSize(lines: readonly string[], width: number) {
  const longest = Math.max(...lines.map((line) => line.length))
  return Math.min(longest > 9 ? 128 : 148, Math.floor(width / (longest * 0.52)))
}

function lineSize(line: string, width: number) {
  return Math.max(26, Math.min(34, Math.floor(width / (line.length * 0.5))))
}

export function MemeOgCard({
  meme,
  siteName,
  image,
  portrait,
}: {
  meme: MemePublic
  siteName: string
  image: string
  portrait: boolean
}) {
  const frame = portrait
    ? { right: 72, top: 64, width: 282, aspect: 9 / 16, rotate: 0, text: 680 }
    : { right: 72, top: 190, width: 420, aspect: 4 / 3, rotate: 3, text: 590 }
  const size = titleSize(meme.og.title, frame.text)
  const line = lineSize(meme.og.line, frame.text)
  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        width: OG_WIDTH,
        height: OG_HEIGHT,
        overflow: 'hidden',
        background: brand.stage,
        color: brand.stageForeground,
        fontFamily: 'Archivo',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 72,
          top: 64,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <span style={{ fontFamily: 'Anton', fontSize: 34, lineHeight: '40px', letterSpacing: 1 }}>
          {siteName.toUpperCase()}
        </span>
        <span
          style={{
            padding: '0 14px',
            borderRadius: 999,
            background: brand.lime,
            color: brand.stage,
            fontFamily: 'Anton',
            fontSize: 22,
            lineHeight: '36px',
            letterSpacing: 1,
          }}
        >
          {meme.og.tag.toUpperCase()}
        </span>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          top: 168,
          width: frame.text,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'Anton',
          fontSize: size,
          lineHeight: 0.96,
        }}
      >
        {meme.og.title.map((line) => (
          <span key={line}>{line.toUpperCase()}</span>
        ))}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          bottom: 64,
          width: frame.text,
          fontSize: line,
          lineHeight: 1.25,
          fontWeight: 500,
          color: brand.stageMuted,
        }}
      >
        {meme.og.line}
      </div>
      {/* 描边外移 5：satori 不支持 outline，用外层黄绿底加内边距画出同样的效果 */}
      <div
        style={{
          position: 'absolute',
          right: frame.right - 9,
          top: frame.top - 9,
          display: 'flex',
          padding: 4,
          borderRadius: 29,
          border: `4px solid ${brand.lime}`,
          ...(frame.rotate ? { transform: `rotate(${frame.rotate}deg)` } : {}),
        }}
      >
        <div
          style={{
            position: 'relative',
            display: 'flex',
            width: frame.width,
            height: Math.round(frame.width / frame.aspect),
            borderRadius: 20,
            overflow: 'hidden',
            background: brand.tile,
          }}
        >
          <img
            src={image}
            alt=""
            width={frame.width}
            height={Math.round(frame.width / frame.aspect)}
            style={{ objectFit: 'cover', width: '100%', height: '100%' }}
          />
          <span
            style={{
              position: 'absolute',
              right: 12,
              top: 12,
              padding: '3px 10px',
              borderRadius: 4,
              background: brand.scrim,
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 700,
              letterSpacing: 1,
            }}
          >
            AI GENERATED
          </span>
        </div>
      </div>
    </div>
  )
}

async function readBuffer(path: string): Promise<ArrayBuffer> {
  const data = await readFile(path)
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
}

let fonts:
  | Promise<{ name: string; data: ArrayBuffer; weight: 400 | 500 | 700; style: 'normal' }[]>
  | undefined

function brandFonts(fontDir: string) {
  fonts ??= Promise.all([
    readBuffer(join(fontDir, 'anton-latin-400-normal.woff.bin')).then((data) => ({
      name: 'Anton',
      data,
      weight: 400 as const,
      style: 'normal' as const,
    })),
    readBuffer(join(fontDir, 'archivo-latin-500-normal.woff.bin')).then((data) => ({
      name: 'Archivo',
      data,
      weight: 500 as const,
      style: 'normal' as const,
    })),
    readBuffer(join(fontDir, 'archivo-latin-700-normal.woff.bin')).then((data) => ({
      name: 'Archivo',
      data,
      weight: 700 as const,
      style: 'normal' as const,
    })),
  ])
  return fonts
}

/** publicDir 为 apps/web/public；配图取梗配置 og.image（public/ 下路径），以 data URL 内嵌 */
export async function renderMemeOgImage(
  meme: MemePublic,
  options: { publicDir: string; siteName: string },
): Promise<Uint8Array> {
  const bytes = new Uint8Array(await readFile(join(options.publicDir, meme.og.image)))
  const size = imageSize(bytes)
  if (!size) throw new Error(`Unsupported share image for meme ${meme.id}: ${meme.og.image}`)
  const mime = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'
  const image = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`
  const response = await ImageResponse.create(
    <MemeOgCard
      meme={meme}
      siteName={options.siteName}
      image={image}
      portrait={size.height > size.width}
    />,
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts: await brandFonts(join(options.publicDir, 'fonts/share-card')),
    },
  )
  if (!response.ok) throw new Error(`Meme share image render failed: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}
