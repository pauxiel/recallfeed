import type { AccessTokenEnv } from "@recallfeed/api/access";
import type { Env as ApiEnv } from "@recallfeed/api";

/** The ReflectionFeed Worker's environment: the shared API's settings plus the Access token settings. */
export type ReflectionFeedEnv = ApiEnv &
  AccessTokenEnv & {
    /** Shown in the page title. */
    APP_NAME?: string;
    /** Static assets, served by Cloudflare. */
    ASSETS: Fetcher;
    /** The private R2 bucket for card pictures. Absent until it is set up; then there are no pictures. */
    IMAGES?: R2Bucket;
    /** Workers AI, for making pictures. Absent locally and until it is set up. */
    AI?: Ai;
  };
