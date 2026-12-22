export declare const OLD_PAGE_BASELINE: Record<string, number>
export declare function checkKlingCostBundle(
  clientDir: string,
  baselines?: Record<string, number>,
): { errors: string[]; report: string[] }
