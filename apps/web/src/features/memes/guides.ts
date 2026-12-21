import type { MemeId } from './types.ts'

/**
 * 梗落地页首屏以下的说明：做法、成片说明、选图建议、常见问题与对策、用途（常见问题在梗配置里，与 FAQPage 结构化数据同源）。
 * 每页按自己的梗写，不互相复制段落；小标题下直接给内容，不写预告下文的导语。
 * 单独成文件，不放进梗配置：首页和生成页也引用梗配置，这些长文只进落地页的分包。
 * 写法以真实流程和规则为准：先登录再上传（create-view.tsx），上传格式见 upload.ts，排队与退分见
 * packages/ai/src/media/meme-queue.ts，图片与视频的规则见 content/legal/en/terms.mdx。
 * 积分数、免费额度不写死，页面上的按钮和卡片会显示；AI 标注只在结果页，不写成下载文件自带。
 */
type Item = { readonly title: string; readonly text: string }

export interface MemeGuide {
  readonly howTo: { readonly title: string; readonly steps: readonly Item[] }
  /** 拿到的是什么样的视频、费用怎么算 */
  readonly about: { readonly title: string; readonly paragraphs: readonly string[] }
  readonly tips: {
    readonly title: string
    readonly good: readonly string[]
    readonly avoid: readonly string[]
  }
  /** 常见的选图问题和对策，只写换图、裁图这类用户能做的事，不承诺成片效果 */
  readonly fixes: { readonly title: string; readonly items: readonly Item[] }
  readonly ideas: { readonly title: string; readonly items: readonly Item[] }
}

const fixesTitle = 'Common picture problems'

export const memeGuides: Readonly<Record<MemeId, MemeGuide>> = {
  dance: {
    howTo: {
      title: 'Make a dance video',
      steps: [
        {
          title: 'Pick a full-body picture',
          text: 'Choose one standing subject with arms and legs in view. A photo of yourself, a pet photo or a drawing works.',
        },
        {
          title: 'Sign in and upload',
          text: 'Select Make a dance video and sign in. Choose a JPEG, PNG or WebP and confirm you have permission to use it.',
        },
        {
          title: 'Generate',
          text: 'Check the credit cost on the button, then press Generate. You can leave the page while you wait.',
        },
        {
          title: 'Save your clip',
          text: 'Download the dance when it’s ready. You can find it again in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'You get a short, silent clip of your subject dancing. The dance style is preset, so there are no moves or music to pick.',
        'Photos, drawings and 3D characters can all work. What matters is that the arms, legs and feet are visible and stand out from the background.',
        'Finished videos use credits even if you’d like another take, so pick your clearest full-body picture first. If generation fails, we release the credits set aside for it.',
      ],
    },
    tips: {
      title: 'Photo tips',
      good: [
        'Head to feet in the frame, with some space on each side',
        'Standing upright and facing the camera',
        'Arms and legs clear of furniture or other people',
        'A plain or tidy background',
        'A sharp picture with even light',
      ],
      avoid: [
        'Selfies, close-ups or pictures cut off at the waist or knees',
        'Sitting or lying down',
        'Crowds or several people overlapping each other',
        'A very small, dark or blurry subject',
        'Public figures, anyone who is or looks under 18, or nudity',
      ],
    },
    fixes: {
      title: fixesTitle,
      items: [
        {
          title: 'Feet or hands out of frame',
          text: 'Step back or pick a wider shot so the whole body fits, with a little space under the feet and above the head.',
        },
        {
          title: 'Arms pressed to the body',
          text: 'Crossed arms or hands in pockets are hard to tell apart from the body. Pick a pose with a small gap between the arms and the sides.',
        },
        {
          title: 'A busy background',
          text: 'Mirrors, posters or other people behind the subject make the outline harder to read. Stand in front of a plain wall or open space.',
        },
        {
          title: 'Photo taken from above',
          text: 'Shots from high up shrink the legs. Take the picture from about waist height, straight on.',
        },
      ],
    },
    ideas: {
      title: 'Dance video ideas',
      items: [
        {
          title: 'Birthday greetings',
          text: 'Send a dancing clip of the birthday person if they’re 18 or older and have agreed, or use a character they like that you have permission to use.',
        },
        { title: 'Pet clips', text: 'Drop a dancing dog or cat into the group chat.' },
        {
          title: 'Your own characters',
          text: 'Give a character you drew a dance for your next art post.',
        },
        {
          title: 'Add a soundtrack',
          text: 'Add a voiceover or music you have permission to use before you post.',
        },
      ],
    },
  },
  hug: {
    howTo: {
      title: 'Make a hug video',
      steps: [
        {
          title: 'Put them side by side',
          text: 'Use one picture with both subjects in it. If you have two photos, combine them before you upload.',
        },
        {
          title: 'Sign in and upload',
          text: 'Select Make a hug video and sign in. Choose a JPEG, PNG or WebP you have permission to use. Anyone shown must be 18 or older and agree to appear.',
        },
        {
          title: 'Generate',
          text: 'Check the credit cost on Generate. You can leave the page once your video is in line.',
        },
        {
          title: 'Save the hug',
          text: 'Download the finished clip from the result page or find it later in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'You get a short, silent clip of the two subjects moving toward each other for a hug.',
        'Good starting pictures: two friends standing shoulder to shoulder, two pets sitting on the same sofa, or two characters drawn on the same page.',
        'Finished videos use credits even if you’d like a redo. If generation fails, we release the credits set aside for it.',
      ],
    },
    tips: {
      title: 'Photo tips',
      good: [
        'Two subjects side by side',
        'Both faces and upper bodies clearly visible',
        'A little space around the pair',
        'Both about the same size in the picture',
        'Good light and sharp focus',
      ],
      avoid: [
        'One subject alone, or three or more',
        'Two subjects far apart at opposite edges of the picture',
        'One subject hidden behind the other',
        'Cropped heads or shoulders',
        'Public figures, anyone who is or looks under 18, or anyone who hasn’t agreed to appear',
      ],
    },
    fixes: {
      title: fixesTitle,
      items: [
        {
          title: 'One looks much bigger',
          text: 'If one subject stands closer to the camera, the pair won’t match. Pick a picture where both are about the same distance away.',
        },
        {
          title: 'Two photos put together',
          text: 'Scale both subjects to the same size, line them up at the same height and match the light. Leave no border or gap between the two halves.',
        },
        {
          title: 'A pet and a person',
          text: 'Sit or kneel next to your pet so both faces are at about the same level, and keep the pet’s head in view.',
        },
        {
          title: 'A busy group photo',
          text: 'Crop to the two subjects you want, keeping both heads and shoulders inside the picture.',
        },
      ],
    },
    ideas: {
      title: 'Hug video ideas',
      items: [
        { title: 'Long-distance hellos', text: 'Send a hug to a friend who lives far away.' },
        { title: 'Pets and plush toys', text: 'Put your pet next to its favorite plush toy.' },
        { title: 'Character pairs', text: 'Make two characters you drew hug.' },
        { title: 'Anniversary messages', text: 'Send a hug in an anniversary message.' },
      ],
    },
  },
  sway: {
    howTo: {
      title: 'Make a sway video',
      steps: [
        {
          title: 'Find one standing subject',
          text: 'Show the whole body with room on both sides. Try a photo of yourself, a pet, a figure or a drawing.',
        },
        {
          title: 'Sign in and upload',
          text: 'Select Make a sway video and sign in. Choose a JPEG, PNG or WebP and check the box to confirm you have permission to use it.',
        },
        {
          title: 'Generate',
          text: 'Check the credit cost on Generate. If generation fails, we release the credits set aside for it.',
        },
        {
          title: 'Save your clip',
          text: 'Download the sway or come back to it later in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'Your subject stays in place and sways from side to side in a short, silent clip.',
        'Try a full-body picture of a mascot, pet or collectible figure. Leave room for it to sway.',
        'For Sway, crop the picture to one subject and keep the whole body in view. To animate a pair, try Hug.',
      ],
    },
    tips: {
      title: 'Photo tips',
      good: [
        'One subject, standing, with the whole body in the frame',
        'Arms resting at the sides',
        'Facing the camera or turned slightly',
        'Space on the left and right of the subject',
        'A clear, well-lit picture',
      ],
      avoid: [
        'Two or more people (use Hug for a pair)',
        'Pictures cut off at the knees or waist',
        'Sitting or lying poses',
        'Heavy blur, low light or a very small picture',
        'Public figures, anyone who is or looks under 18, or nudity',
      ],
    },
    fixes: {
      title: fixesTitle,
      items: [
        {
          title: 'Subject touching the edges',
          text: 'With no room at the sides there’s nowhere to sway. Pick a wider shot, or add plain space on both sides before you upload.',
        },
        {
          title: 'A figure on a shelf',
          text: 'Take it off the shelf and photograph it straight on against a plain wall, with the base and the top of the head in view.',
        },
        {
          title: 'A pet that won’t stand still',
          text: 'Use a photo where your pet is standing with all four legs in view, taken at its eye level rather than from above.',
        },
        {
          title: 'Hands full',
          text: 'A phone, bag or drink in hand covers the arms. Choose a picture with the arms relaxed and empty.',
        },
      ],
    },
    ideas: {
      title: 'Sway video ideas',
      items: [
        {
          title: 'Story backgrounds',
          text: 'Use the sway as a background for a short story or post.',
        },
        {
          title: 'Collectible figures',
          text: 'Make a figure from your shelf sway for a collection post.',
        },
        {
          title: 'Pet clips',
          text: 'Make a short sway clip from a full-body shot of your cat or dog.',
        },
        { title: 'Chat replies', text: 'Send a sway as your “all good” reply.' },
      ],
    },
  },
  headbop: {
    howTo: {
      title: 'Make a head bop video',
      steps: [
        {
          title: 'Pick a front-facing picture',
          text: 'Choose one pet, cartoon or person facing the camera. Use a waist-up or full-body picture.',
        },
        {
          title: 'Sign in and upload',
          text: 'Select Make a headbop video and sign in. Choose a JPEG, PNG or WebP and check the box to confirm you have permission to use it.',
        },
        {
          title: 'Generate',
          text: 'Check the credit cost and press Generate. You can leave the page while your video is being made.',
        },
        {
          title: 'Save your clip',
          text: 'Download the finished video or find it later in My videos.',
        },
      ],
    },
    about: {
      title: 'What you get',
      paragraphs: [
        'A short, silent clip of your subject nodding. Download it to send as a reaction.',
        'Pick a picture with one subject for a clearer nod.',
        'If the head turns instead of nodding, try a front-facing picture. Finished videos use credits even if you’d like another take.',
      ],
    },
    tips: {
      title: 'Photo tips',
      good: [
        'One subject facing the camera, with the face clearly visible',
        'Cartoons, drawings or mascots with a clear face',
        'Waist-up or full-body framing with a little space above the head',
        'Even light and a sharp, in-focus picture',
        'A background that doesn’t blend into the hair or ears',
      ],
      avoid: [
        'Group photos or two subjects in one picture',
        'Side profiles, or faces covered by hands, hats or hair',
        'Pets looking away from the camera',
        'Tiny subjects far from the camera, or dark and blurry pictures',
        'Public figures, anyone who is or looks under 18, or nudity',
      ],
    },
    fixes: {
      title: fixesTitle,
      items: [
        {
          title: 'Top of the head cut off',
          text: 'A head touching the top edge has no room to nod. Leave a little space above it, or pick a shot taken from farther back.',
        },
        {
          title: 'Hair or ears blend in',
          text: 'Dark hair against a dark wall, or a black cat on a black sofa, hides the outline. Pick a picture with a lighter background.',
        },
        {
          title: 'Sunglasses, masks or hands',
          text: 'Pick a picture where the whole face is visible, from the forehead to the chin.',
        },
        {
          title: 'A close selfie',
          text: 'Arm’s-length selfies often tilt or crop the head. Use the timer or ask a friend to take the picture from a few steps away.',
        },
      ],
    },
    ideas: {
      title: 'Head bop ideas',
      items: [
        {
          title: 'Pet reactions',
          text: 'Turn a photo of your cat or dog into a nodding reaction for group chats.',
        },
        { title: 'Comments', text: 'Use a nodding clip to reply to a friend’s post.' },
        {
          title: 'Your artwork',
          text: 'Make one of your drawings nod. Use characters you created or have permission to use.',
        },
        {
          title: 'Add sound',
          text: 'Add a voiceover or music you have permission to use before you post.',
        },
      ],
    },
  },
}
