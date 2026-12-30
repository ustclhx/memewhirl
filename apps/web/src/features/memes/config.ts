import type { HostedMeme, LandingMeme, MemePublic } from './types.ts'

// 梗配置（openspec add-meme-generator-v1）。顺序即首页和生成页的展示顺序。
// 示例与卡片图只用虚构或卡通形象；正式上线前换成项目自己的示例，保留 AI GENERATED 标注。
const peopleFaq = {
  q: 'Can I use a photo of a person?',
  a: 'Use a photo you have the right to use. Everyone shown must be 18 or older and agree to appear in the AI video. Even with permission, we block public figures (including celebrities), anyone who is or looks under 18, sexual content, nudity and intimate images. If we can’t tell, we block the picture. You can appeal at /report.',
} as const

export const memes: readonly MemePublic[] = [
  {
    id: 'dance',
    slug: 'ai-dance-generator',
    name: 'Dance',
    credits: 8,
    card: {
      line: 'Make a dance video from one full-body picture.',
      image: '/memes/dance/card.jpg',
    },
    landing: {
      title: 'AI Dance Generator',
      h1: ['AI DANCE', 'GENERATOR'],
      intro: 'Turn a full-body picture into a short, silent dance video.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What pictures work?',
          a: 'Show the whole body in the frame. Works with artwork, pet pictures, or photos where everyone is 18+ and agrees.',
        },
        peopleFaq,
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
      ],
    },
    example: {
      video: '/memes/dance/example.mp4',
      poster: '/memes/dance/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'AI DANCE',
      title: ['MAKE IT', 'DANCE'],
      line: 'Make a dance video from one full-body picture.',
      image: '/memes/dance/card.jpg',
    },
  },
  {
    id: 'hug',
    slug: 'ai-hug-generator',
    name: 'Hug',
    credits: 8,
    card: { line: 'Make a hug video from one picture of two.', image: '/memes/hug/card.jpg' },
    landing: {
      title: 'AI Hug Generator',
      h1: ['AI HUG', 'GENERATOR'],
      intro:
        'Start with two characters, pets or people side by side in one picture. Turn it into a short, silent hug video.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What pictures work?',
          a: 'Use one picture with both side by side. Works with artwork, pet pictures, or photos where everyone is 18+ and agrees.',
        },
        peopleFaq,
        {
          q: 'Does the video have sound?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
      ],
    },
    example: {
      video: '/memes/hug/example.mp4',
      poster: '/memes/hug/poster.jpg',
      width: 832,
      height: 464,
    },
    og: {
      tag: 'AI HUG',
      title: ['MAKE THEM', 'HUG'],
      line: 'Make a hug video from one picture of two.',
      image: '/memes/hug/card.jpg',
    },
  },
  {
    id: 'sway',
    slug: 'ai-sway-dance',
    name: 'Sway',
    credits: 8,
    card: {
      line: 'Make a side-to-side sway video from one full-body picture.',
      image: '/memes/sway/card.jpg',
    },
    landing: {
      title: 'AI Sway Dance Generator',
      h1: ['AI SWAY', 'DANCE'],
      intro:
        'Turn one full-body picture into a short, silent side-to-side sway video. Works with one person, a cartoon, a toy figure, or a pet.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What does the sway look like?',
          a: 'The person or character stays in place, swaying side to side with relaxed, swinging arms.',
        },
        {
          q: 'What pictures work?',
          a: "Show one person or character with the whole body in the frame: a photo of yourself, a cartoon or drawing, a toy figure, or a pet. If it's a photo of a real person, they must be 18+ and agree.",
        },
        peopleFaq,
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
      ],
    },
    example: {
      video: '/memes/sway/example.mp4',
      poster: '/memes/sway/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'AI SWAY',
      title: ['MAKE IT', 'SWAY'],
      line: 'Make a side-to-side sway video from one full-body picture.',
      image: '/memes/sway/card.jpg',
    },
  },
  {
    id: 'headbop',
    slug: 'head-bop-animation',
    name: 'Headbop',
    credits: 8,
    card: {
      line: 'Make a headbop animation from one picture.',
      image: '/memes/headbop/card.jpg',
    },
    createTitle: 'AI Headbop Generator',
    landing: {
      title: 'Head Bop Animation Maker – Headbop AI',
      h1: ['HEAD BOP', 'ANIMATION'],
      intro:
        'Turn one picture of a pet, a cartoon or a person into a short, silent headbop animation. The head nods in place while the body stays still.',
      updatedAt: '2026-12-21',
      faq: [
        {
          q: 'What does the headbop look like?',
          a: 'The head nods up and down in place and the shoulders bounce lightly. The rest of the body stays still.',
        },
        {
          q: 'What pictures work with this headbop maker?',
          a: "Use one pet, cartoon or person facing the camera, waist up or full body. No group photos. Cartoons and drawings work best. Pets sometimes turn their head. If it's a photo of a real person, they must be 18+ and agree.",
        },
        peopleFaq,
        {
          q: 'Does the video have music?',
          a: 'No. Videos are silent, so you can add your own sound when you post.',
        },
      ],
    },
    example: {
      video: '/memes/headbop/example.mp4',
      poster: '/memes/headbop/poster.jpg',
      width: 512,
      height: 910,
    },
    og: {
      tag: 'HEAD BOP',
      title: ['MAKE A', 'HEADBOP'],
      line: 'Make a headbop animation from one picture.',
      image: '/memes/headbop/card.jpg',
    },
  },
  {
    id: 'fashion-show',
    slug: 'fashion-show-ai',
    name: 'Fashion Show',
    credits: 20,
    photo: 'self',
    card: {
      line: 'Make a front-row fashion show video from one photo.',
      image: '/memes/fashion-show/card.jpg',
    },
    createTitle: 'AI Fashion Show Generator',
    landing: {
      title: 'Fashion Show AI – Front Row Video Generator',
      h1: ['FASHION', 'SHOW AI'],
      intro:
        'For 20 credits, turn one front-facing photo of just you into a silent, vertical 9:16 fashion show video about 8 seconds long. The camera moves in on you in the front row, then you turn, smile and blink.',
      updatedAt: '2026-12-30',
      // 问答与说明在 fashion-show.content.ts，只在本页加载；照片规则与其他梗不同，不用 peopleFaq
      faq: [],
    },
    example: {
      video: '/memes/fashion-show/example.mp4',
      poster: '/memes/fashion-show/poster.jpg',
      width: 480,
      height: 854,
    },
    og: {
      tag: 'FRONT ROW',
      title: ['FASHION', 'SHOW AI'],
      line: 'Make a front-row fashion show video from one photo.',
      image: '/memes/fashion-show/card.jpg',
    },
  },
]

export function findMeme(id: string): MemePublic | undefined {
  return memes.find((meme) => meme.id === id)
}

export function hasLanding(meme: MemePublic): meme is LandingMeme {
  return meme.host === undefined
}

/**
 * 有自己落地页的梗。站点地图、预渲染、导航、分享图、落地页「More memes」和相关页都只从这里取，
 * 预置动作（HostedMeme）不会产生不存在的地址。
 */
export const landingMemes: readonly LandingMeme[] = memes.filter(hasLanding)

/** 梗在公开站上的入口：自己的落地页，或宿主落地页里的区块（hash 为区块锚点） */
export function memePage(
  meme: MemePublic,
  landings: readonly LandingMeme[] = landingMemes,
): { readonly slug: string; readonly hash?: string } {
  if (hasLanding(meme)) return { slug: meme.slug }
  const host = landings.find((item) => item.id === meme.host)
  if (!host) throw new Error(`Meme ${meme.id} has no landing host`)
  return { slug: host.slug, hash: meme.id }
}

/** 宿主落地页里展示的预置动作 */
export function hostedMemes(
  host: LandingMeme,
  catalog: readonly MemePublic[] = memes,
): readonly HostedMeme[] {
  return catalog.filter((meme): meme is HostedMeme => meme.host === host.id)
}

/** 生成页标题 */
export function memeTitle(meme: MemePublic): string {
  return hasLanding(meme) ? (meme.createTitle ?? meme.landing.title) : meme.title
}
