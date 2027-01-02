export declare const DECORATIVE: readonly { src: RegExp; reason: string }[]
export declare function imageAltErrors(
  page: string,
  html: string,
  decorative?: readonly { src: RegExp; reason: string }[],
): string[]
export declare function checkImageAlt(clientDir: string): { pages: string[]; errors: string[] }
