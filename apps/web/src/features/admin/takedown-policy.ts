import type { TAKEDOWN_CATEGORIES, TAKEDOWN_STATUSES } from '@memewhirl/db'

/** 找到投诉指向的作品后，这些类别须先处置再复核。 */
export function requiresRemovalBeforeReview(
  category: (typeof TAKEDOWN_CATEGORIES)[number],
  sensitive = false,
) {
  return (
    sensitive ||
    category === 'adult_or_minor' ||
    category === 'copyright' ||
    category === 'likeness'
  )
}

export type TakedownDecision = Exclude<(typeof TAKEDOWN_STATUSES)[number], 'open'> | 'appeal_upheld'

export function canAcceptPictureAppeal(
  category: (typeof TAKEDOWN_CATEGORIES)[number],
  sensitive = false,
  removed = false,
) {
  return category === 'other' && !sensitive && !removed
}
