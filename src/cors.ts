import { defaultAllowedOrigins } from "vite";

/** A CORS origin as Vite accepts it: an exact origin string or a pattern. */
export type CorsOrigin = string | RegExp;

/**
 * Hostnames under the TLDs local PHP environments serve sites on: `.test`
 * (Lerd, Valet, Herd), `.localhost` and `.wip` (the Symfony CLI proxy).
 */
export const LOCAL_DEV_ORIGINS = /^https?:\/\/[^:/]+\.(?:test|localhost|wip)(?::\d+)?$/;

/**
 * The origin (scheme, host and port) of `url`, or undefined when it is not an
 * absolute http(s) URL.
 */
export function originOf(url: string | undefined): string | undefined {
    if (!url) {
        return undefined;
    }

    try {
        const { origin, protocol } = new URL(url);
        return protocol === "http:" || protocol === "https:" ? origin : undefined;
    } catch {
        return undefined;
    }
}

export interface CorsOriginsOptions {
    /** The app's own URL, e.g. Symfony's `DEFAULT_URI`; only its origin is used. */
    appUrl?: string;
    /** Further origins to allow. */
    extra?: CorsOrigin | CorsOrigin[];
}

/**
 * The origins the dev server should allow, so pages served by the Symfony app
 * can load scripts from it:
 *
 * - Vite's defaults (`localhost`, `127.0.0.1` and `[::1]` on any port), which
 *   also cover `symfony serve`;
 * - the origin of the app's URL, when given;
 * - any site on a local development TLD ({@link LOCAL_DEV_ORIGINS});
 * - any extra origins.
 */
export function corsOrigins({ appUrl, extra }: CorsOriginsOptions = {}): CorsOrigin[] {
    const app = originOf(appUrl);

    return [defaultAllowedOrigins, LOCAL_DEV_ORIGINS, ...(app ? [app] : []), ...[extra ?? []].flat()];
}
