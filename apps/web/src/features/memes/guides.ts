import type { MemeId } from './types.ts'

/**
 * 梗落地页首屏以下的说明：做法、选图建议和用途（常见问题在梗配置里，与 FAQPage 结构化数据同源）。每页按自己的梗写，不互相复制段落。
 * 单独成文件，不放进梗配置：首页和生成页也引用梗配置，这些长文只进落地页的分包。
 * 写法以真实流程和规则为准（上传格式见 upload.ts，排队与退分见 packages/ai/src/media/meme-queue.ts，
 * 图片与视频的规则见 content/legal/en/terms.mdx）；积分数不写死，页面上的按钮和卡片会显示。
 */
export interface MemeGuide {
  readonly howTo: {
    readonly title: string
    readonly intro: string
    readonly steps: readonly { readonly title: string; readonly text: string }[]
  }
  /** 拿到的是什么样的视频、怎样提高成功率 */
  readonly about: {
    readonly title: string
    readonly paragraphs: readonly string[]
  }
  readonly tips: {
    readonly title: string
    readonly intro: string
    readonly good: readonly string[]
    readonly avoid: readonly string[]
  }
  readonly ideas: {
    readonly title: string
    readonly intro: string
    readonly items: readonly { readonly title: string; readonly text: string }[]
  }
}

export const memeGuides: Readonly<Record<MemeId, MemeGuide>> = {
  dance: {
    howTo: {
      title: 'How to make an AI dance video',
      intro:
        'All you need is one full-body picture. There’s no prompt to write and nothing to edit.',
      steps: [
        {
          title: 'Find a full-body picture',
          text: 'The whole body should be in the frame, from head to feet. Artwork, a pet picture or a photo of yourself all work.',
        },
        {
          title: 'Upload it',
          text: 'Press Make a dance video, choose a JPEG, PNG or WebP file and confirm you have the right to use it. Every picture is checked before it’s used.',
        },
        {
          title: 'Generate',
          text: 'Sign in, then press Generate. The button shows the cost in credits. If the video can’t be made, those credits come back to your balance automatically.',
        },
        {
          title: 'Save your dance',
          text: 'Download the clip when it’s ready, or share it straight from your phone. A copy stays in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'A short, silent video of your subject dancing, made from the single picture you uploaded. The dance style is built in, so there are no moves, music or settings to choose.',
        'The result follows your picture. The clearer the body, arms and legs are, the more natural the movement tends to look. Drawings usually keep their style, and pets keep their colors and markings as well as the model can manage.',
        'If a result isn’t what you hoped for, change the picture rather than repeating the same one: a different pose, a sharper photo or more space around the body often makes the biggest difference. Each finished video uses its credits, so check the tips below first.',
      ],
    },
    tips: {
      title: 'Photo tips',
      intro:
        'A dance moves the arms and legs, so they need to be easy to see. One main subject usually works best.',
      good: [
        'Head to feet in the frame, with some space on each side',
        'Standing upright and facing the camera',
        'Arms and legs clearly visible, not hidden behind furniture or other people',
        'A plain or tidy background',
        'A sharp picture with even light',
      ],
      avoid: [
        'Selfies, close-ups or pictures cut off at the waist or knees',
        'Sitting or lying down',
        'Crowds or several people overlapping each other',
        'A very small, dark or blurry subject',
        'Public figures, anyone under 18 or nudity, which are always blocked',
      ],
    },
    ideas: {
      title: 'Ideas for dance videos',
      intro: 'A few ways people use a short dance clip.',
      items: [
        {
          title: 'Birthdays and celebrations',
          text: 'Make the birthday person dance (with their OK), or their favorite character, and send it as a greeting.',
        },
        {
          title: 'Pet clips',
          text: 'A dancing dog or cat is a fun surprise in a group chat or a story.',
        },
        {
          title: 'Your own characters',
          text: 'Bring a drawing, an original character or a toy figure to life for people who follow your art.',
        },
        {
          title: 'Your own soundtrack',
          text: 'The clip is silent, so you choose the sound: a voiceover, a sound you recorded, or music you’re allowed to use.',
        },
      ],
    },
  },
  hug: {
    howTo: {
      title: 'How to make an AI hug video',
      intro:
        'You need one picture that already shows both of them. The hug is made from that single picture.',
      steps: [
        {
          title: 'Put both in one picture',
          text: 'Use a photo, drawing or edit where the two stand or sit side by side. If they’re in separate pictures, combine them into one image first.',
        },
        {
          title: 'Upload and confirm',
          text: 'Press Make a hug video and choose a JPEG, PNG or WebP file. Confirm you have the right to use it. For a photo of real people, both must be 18 or older and agree.',
        },
        {
          title: 'Press Generate',
          text: 'Sign in if you haven’t yet. The button shows the credit cost. Free videos may wait in line, and you can leave the page while they do.',
        },
        {
          title: 'Download or share the hug',
          text: 'Save the clip to your device or share it from your phone. It also stays in My videos for later.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'A short, silent clip where the two subjects in your picture move toward each other and hug. Everything comes from that one picture, so there’s no second upload and no prompt.',
        'How the two are placed matters more than anything else. Side by side, about the same size and with nothing standing between them usually gives the smoothest hug. If one of them is half hidden, the model has to guess what that part looks like.',
        'A finished video uses its credits even if you’d like another take, so look over the photo tips below before you press Generate. Videos that fail don’t cost anything.',
      ],
    },
    tips: {
      title: 'Photo tips',
      intro:
        'The hug needs two clear subjects with room to turn toward each other. Check both before you upload.',
      good: [
        'Two subjects side by side, both fully in the frame',
        'Both faces and upper bodies clearly visible',
        'A wide picture with a little space around the pair',
        'Both about the same size in the picture',
        'Good light and sharp focus',
      ],
      avoid: [
        'One subject alone, or three or more',
        'Two subjects far apart at opposite edges of the picture',
        'One subject hidden behind the other',
        'Heads or bodies cut off at the edge of the frame',
        'Photos of someone who hasn’t agreed, anyone under 18, or public figures',
      ],
    },
    ideas: {
      title: 'Ideas for hug videos',
      intro: 'A hug clip says a lot without any words.',
      items: [
        {
          title: 'Long-distance hellos',
          text: 'Put the two of you in one picture and send a hug to someone who lives far away.',
        },
        {
          title: 'Pet best friends',
          text: 'Two pets that share a home, or a pet and its favorite plush toy.',
        },
        {
          title: 'Character pairs',
          text: 'Two of your own characters, mascots or drawings sharing a moment.',
        },
        {
          title: 'Thank-yous and anniversaries',
          text: 'Add a short hug clip to a message or story, and put your own words around it.',
        },
      ],
    },
  },
  sway: {
    howTo: {
      title: 'How to make a sway dance video',
      intro:
        'Sway is the gentlest move on the site: the subject stays in one spot and rocks from side to side.',
      steps: [
        {
          title: 'Choose a full-body picture',
          text: 'Pick one person or character with the whole body showing: you, a cartoon, a toy figure or a pet.',
        },
        {
          title: 'Upload and tick the box',
          text: 'JPEG, PNG and WebP files work. Ticking the box confirms you have the right to use the picture, and then we check it automatically.',
        },
        {
          title: 'Generate the sway',
          text: 'Sign in and press Generate. The cost is on the button. If the video doesn’t come out, its credits are returned.',
        },
        {
          title: 'Keep it or share it',
          text: 'Download the clip, share it from your phone, or come back to it later in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'A short, silent video where your subject stays in place and sways from side to side, with the arms swinging loosely.',
        'Because the move is calm, Sway suits subjects that would look odd doing a full dance: a portrait, a collectible figure, a pet or a mascot. It still needs the whole body in the picture, since the hips, legs and arms all move.',
        'With more than one person in the picture, the result is hard to predict. Crop to one subject before you upload, and use Hug when you want two of them in the same clip.',
      ],
    },
    tips: {
      title: 'Photo tips',
      intro:
        'The sway moves the whole body and lets the arms swing, so a full, uncropped figure gives the best result.',
      good: [
        'One subject, standing, with the whole body in the frame',
        'Arms free at the sides rather than crossed or holding things',
        'Facing the camera or turned slightly',
        'Space on the left and right of the subject',
        'A clear, well-lit picture',
      ],
      avoid: [
        'Two or more people (use Hug for a pair)',
        'Pictures cut off at the knees or waist',
        'Sitting or lying poses',
        'Heavy blur, low light or a very small picture',
        'Public figures, anyone under 18 or nudity',
      ],
    },
    ideas: {
      title: 'Ideas for sway videos',
      intro: 'A slow sway fits places where a big dance would be too much.',
      items: [
        {
          title: 'Calm, looping clips',
          text: 'The side-to-side move is easy to loop as a story background or a short post.',
        },
        {
          title: 'Toy and figure collections',
          text: 'Make a figure from your shelf sway for a collection post.',
        },
        {
          title: 'Pets in a funny pose',
          text: 'A cat or dog standing in full view, swaying along.',
        },
        {
          title: 'Mood replies',
          text: 'A gentle sway says “vibing” or “all good” in a chat.',
        },
      ],
    },
  },
  headbop: {
    howTo: {
      title: 'How to make a head bop video',
      intro: 'It takes one picture and a few clicks. You don’t write a prompt or edit anything.',
      steps: [
        {
          title: 'Pick your picture',
          text: 'Choose one pet, cartoon or person facing the camera. Waist-up and full-body shots both work.',
        },
        {
          title: 'Upload and confirm',
          text: 'Press Make a headbop video, upload a JPEG, PNG or WebP file and tick the box to confirm you have the right to use it. A blocked picture costs nothing.',
        },
        {
          title: 'Press Generate',
          text: 'Sign in first if you haven’t. The button shows the credit cost. Your video then waits in line or starts right away, and you can leave the page.',
        },
        {
          title: 'Download or share',
          text: 'When it’s ready, download the clip or share it from your phone. It’s also saved in My videos, where only you can see it.',
        },
      ],
    },
    about: {
      title: 'Good to know',
      paragraphs: [
        'You get a short, silent video file of your subject nodding along. It plays in chats and on social apps that accept video, and you can loop it in any video editor if you want it to run longer.',
        'Headbop follows the same picture rules as every other meme on the site, plus one of its own: keep it to one subject. With a group photo, the model can’t tell whose head should move.',
        'Results depend on the picture. If the nod looks stiff or the head turns instead, try a picture where the face points straight at the camera, or try a drawing of the same character. Each finished video uses its credits, so it’s worth picking the clearest picture first.',
      ],
    },
    tips: {
      title: 'Photo tips',
      intro:
        'The headbop moves the head and shoulders, so the face and head matter most in your picture.',
      good: [
        'One subject facing the camera, with the face clearly visible',
        'Cartoons, drawings and mascots, which usually give the cleanest nod',
        'Waist-up or full-body framing with a little space above the head',
        'Even light and a sharp, in-focus picture',
        'A background that doesn’t blend into the hair or ears',
      ],
      avoid: [
        'Group photos or two subjects in one picture',
        'Side profiles, or faces covered by hands, hats or hair',
        'Pets looking away, since they sometimes turn their head instead of nodding',
        'Tiny subjects far from the camera, or dark and blurry pictures',
        'Public figures, anyone under 18 or nudity, which are always blocked',
      ],
    },
    ideas: {
      title: 'Ideas for head bop videos',
      intro: 'A short nod works almost anywhere you’d use a reaction.',
      items: [
        {
          title: 'Pet reactions',
          text: 'Turn a photo of your cat or dog into a nodding reaction for group chats.',
        },
        {
          title: 'Fan art and original characters',
          text: 'Make your own drawing bob along. Use characters you made or have permission to use.',
        },
        {
          title: 'Posts with your own sound',
          text: 'The video is silent. Add your voice or music you’re allowed to use when you post, and the nod keeps time with it.',
        },
        {
          title: 'Quick replies',
          text: 'A nodding clip works as a “yes”, “agreed” or “love this” in a chat.',
        },
      ],
    },
  },
}
