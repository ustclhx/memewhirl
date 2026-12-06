import type { MemePublic } from './types.ts'

// 第一版两个梗（openspec add-meme-generator-v1）。顺序即首页和生成页的展示顺序。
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
]

export function findMeme(id: string): MemePublic | undefined {
  return memes.find((meme) => meme.id === id)
}
