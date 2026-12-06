export const UPLOAD_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export function isUploadMimeType(mime: string) {
  return UPLOAD_MIME_TYPES.some((allowed) => allowed === mime)
}
