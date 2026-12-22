export declare const LANDING_BASELINE: Record<string, number>
export declare const LANDING_GROWTH_LIMIT: number
export declare function checkObsessionBundle(
  clientDir: string,
  baselines?: Record<string, number>,
): { errors: string[]; report: string[] }
