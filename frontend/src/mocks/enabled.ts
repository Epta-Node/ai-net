export interface MockEnv {
  MODE?: string;
  PROD?: boolean;
  VITE_MSW_ENABLED?: boolean | string;
}

/**
 * MSW is only started when explicitly requested (or under Vitest), never just
 * because the app happens to be running on localhost. Production builds always
 * return false, and the production bundle guard test enforces that MSW is
 * tree-shaken out entirely.
 */
export function isMockingEnabled(env: MockEnv): boolean {
  if (env.PROD === true || env.MODE === 'production') return false;
  if (env.MODE === 'test') return true;
  return env.VITE_MSW_ENABLED === true || env.VITE_MSW_ENABLED === 'true';
}
