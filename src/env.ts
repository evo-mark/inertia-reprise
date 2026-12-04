import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadEnv } from "vite";

/**
 * Vite modes mapped to the Symfony environments whose `.env.<env>` files they
 * should read. Any other mode is used as the environment name as-is.
 */
const SYMFONY_ENVIRONMENTS: Record<string, string> = {
    development: "dev",
    production: "prod",
};

/**
 * Whether `dir` looks like a Symfony application root: a `.env` beside a
 * `composer.json`.
 */
function isAppRoot(dir: string): boolean {
    return existsSync(join(dir, ".env")) && existsSync(join(dir, "composer.json"));
}

/**
 * Walks up from `start` (inclusive) to the filesystem root and returns the
 * first directory holding both a `.env` and a `composer.json`, i.e. the
 * Symfony application whose dev server this is. A bundle developed inside an
 * app (e.g. `packages/my-bundle`) has its own `composer.json` but no `.env`,
 * so the search carries on up to the app.
 */
export function findEnvDir(start: string): string | undefined {
    let dir = resolve(start);

    while (true) {
        if (isAppRoot(dir)) {
            return dir;
        }

        const parent = dirname(dir);
        if (parent === dir) {
            return undefined;
        }
        dir = parent;
    }
}

/**
 * The directory to read the Symfony `.env` files from:
 *
 * - `envDir` from the plugin options, relative to the Vite root;
 * - otherwise Vite's own `envDir`, when it is set to a path;
 * - otherwise the nearest Symfony app root at or above the Vite root.
 *
 * `false` disables env loading.
 */
export function resolveEnvDir(
    envDir: string | false | undefined,
    viteEnvDir: string | false | undefined,
    root: string,
): string | undefined {
    if (envDir === false) {
        return undefined;
    }

    if (typeof envDir === "string") {
        return resolve(root, envDir);
    }

    if (typeof viteEnvDir === "string") {
        return resolve(root, viteEnvDir);
    }

    return findEnvDir(root);
}

/**
 * Reads the given variables from the Symfony `.env` files in `envDir`, using
 * the environment that matches the Vite `mode` (`.env`, `.env.local`,
 * `.env.<env>`, `.env.<env>.local`, then real environment variables, as Vite
 * merges them).
 */
export function loadSymfonyEnv(envDir: string, mode: string, keys: string[]): Record<string, string> {
    const environment = SYMFONY_ENVIRONMENTS[mode] ?? mode;
    // loadEnv() matches by prefix, so keep only the exact keys asked for.
    const env = loadEnv(environment, envDir, keys);

    return Object.fromEntries(keys.filter((key) => env[key] !== undefined).map((key) => [key, env[key]]));
}
