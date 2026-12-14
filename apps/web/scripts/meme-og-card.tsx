// 站点与梗落地页的分享图（1200×630）沿用设计稿的海报版式：
// 近黑底；左上站名（Anton 34）加黄绿标签；标题 Anton 148、行高 0.96、两行（任一行超过 9 个字母降到 128）；
// 底部一句 Archivo 500、34 号、说明色；右侧配图带 4px 黄绿描边与「AI GENERATED」标注。
// 竖版配图按 og-dance 的摆法（宽 282，9:16），横版按 og-hug 的摆法（宽 420，4:3，歪 3 度）。
// 只在 Node 构建期运行（satori 不读 CSS 变量），颜色取品牌层 brand.css 的同名值。
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'cf-workers-og/node'
import type { LandingMeme } from '../src/features/memes/types.ts'

const brand = {
  stage: '#0c0c10',
  stageForeground: '#f5f5f0',
  stageMuted: '#b4b4bd',
  lime: '#c8ff3d',
  scrim: 'rgba(12,12,16,0.72)',
  tile: '#24242d',
}
const displayFont = { fontFamily: 'Anton', fontWeight: 400 } as const
const bodyFont = 'Archivo'

type OgCopy = Omit<LandingMeme['og'], 'tag' | 'image'> & { tag?: string }
type OgImage = { src: string; width: number; height: number }
type OgRenderOptions = { publicDir: string; siteName: string }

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

// Archivo 500 平均宽约 0.5em，底部一句保持一行（最大 34，最小 26）。
function lineSize(line: string, width: number) {
  return Math.max(26, Math.min(34, Math.floor(width / (line.length * 0.5))))
}

function MemeOgCard({
  copy,
  siteName,
  image,
  secondaryImage,
}: {
  copy: OgCopy
  siteName: string
  image: OgImage
  secondaryImage?: OgImage
}) {
  const portrait = image.height > image.width
  const frame = portrait
    ? { right: 72, top: 64, width: 282, aspect: 9 / 16, rotate: 0, copyWidth: 680 }
    : { right: 72, top: 190, width: 420, aspect: 4 / 3, rotate: 3, copyWidth: 590 }
  const titleSize = copy.title.some((line) => line.replace(/\s/g, '').length > 9) ? 128 : 148
  const line = lineSize(copy.line, frame.copyWidth)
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
        fontFamily: bodyFont,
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
        <span style={{ ...displayFont, fontSize: 34, lineHeight: '40px', letterSpacing: 1 }}>
          {siteName.toUpperCase()}
        </span>
        {copy.tag && (
          <span
            style={{
              ...displayFont,
              padding: '0 14px',
              borderRadius: 999,
              background: brand.lime,
              color: brand.stage,
              fontSize: 22,
              lineHeight: '36px',
              letterSpacing: 1,
            }}
          >
            {copy.tag.toUpperCase()}
          </span>
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          top: 168,
          display: 'flex',
          flexDirection: 'column',
          ...displayFont,
          fontSize: titleSize,
          lineHeight: 0.96,
          // 横版配图较宽，收紧字距以保留 148 的标题字号和两列之间的空间。
          letterSpacing: portrait ? 0 : -4,
        }}
      >
        {copy.title.map((line) => (
          <span key={line}>{line.toUpperCase()}</span>
        ))}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 72,
          bottom: 64,
          width: frame.copyWidth,
          fontSize: line,
          lineHeight: 1.25,
          fontWeight: 500,
          color: brand.stageMuted,
        }}
      >
        {copy.line}
      </div>
      {secondaryImage && (
        <img
          src={secondaryImage.src}
          alt=""
          width={200}
          height={Math.round((200 * secondaryImage.height) / secondaryImage.width)}
          style={{
            position: 'absolute',
            right: 312,
            bottom: 80,
            borderRadius: 16,
            objectFit: 'cover',
            transform: 'rotate(-5deg)',
          }}
        />
      )}
      {/* 描边外移 5：satori 不支持 outline，用外层边框和内边距画出同样的效果 */}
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
            src={image.src}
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
  fonts ??= Promise.all(
    [
      { name: displayFont.fontFamily, weight: displayFont.fontWeight },
      { name: bodyFont, weight: 500 as const },
      { name: bodyFont, weight: 700 as const },
    ].map(async ({ name, weight }) => ({
      name,
      data: await readBuffer(
        join(fontDir, `${name.toLowerCase()}-latin-${weight}-normal.woff.bin`),
      ),
      weight,
      style: 'normal' as const,
    })),
  )
  return fonts
}

async function loadOgImage(publicDir: string, path: string): Promise<OgImage> {
  const bytes = await readFile(join(publicDir, path))
  const size = imageSize(bytes)
  if (!size) throw new Error(`Unsupported share image: ${path}`)
  const mime = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg'
  return { ...size, src: `data:${mime};base64,${bytes.toString('base64')}` }
}

/** publicDir 为 apps/web/public，配图和字体以本地文件加载。 */
export async function renderMemeOgImage(
  copy: OgCopy & { image: string; secondaryImage?: string },
  options: OgRenderOptions,
): Promise<Uint8Array> {
  const [image, secondaryImage, fonts] = await Promise.all([
    loadOgImage(options.publicDir, copy.image),
    copy.secondaryImage ? loadOgImage(options.publicDir, copy.secondaryImage) : undefined,
    brandFonts(join(options.publicDir, 'fonts/share-card')),
  ])
  const response = await ImageResponse.create(
    <MemeOgCard
      copy={copy}
      siteName={options.siteName}
      image={image}
      {...(secondaryImage && { secondaryImage })}
    />,
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts,
    },
  )
  if (!response.ok) throw new Error(`Meme share image render failed: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}
