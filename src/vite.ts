import { existsSync } from "node:fs";
import { resolve } from "node:path";
import inertia from "@inertiajs/vite";
import Symfony from "@symfony/reprise/vite";
import type { AddressInfo } from "node:net";
import type { Plugin, PluginOption, UserConfig, ViteDevServer } from "vite";
import { corsOrigins, type CorsOrigin } from "./cors";
import { loadSymfonyEnv, resolveEnvDir } from "./env";
import {
    isAbsolutePublicPath,
    listeningOrigin,
    normalizePublicPath,
    prefixedBase,
    proxyPrefix,
    withPrefix,
    withoutPrefix,
} from "./proxy";

export type { CorsOrigin } from "./cors";

export interface InertiaRepriseSsrOptions {
    /**
     * Entry points for SSR builds. Defaults to `assets/ssr.js` when that file
     * exists, otherwise to the top-level `input`.
     */
    input?: Record<string, string>;
    /** @default "var/ssr" */
    outDir?: string;
    /** @default "ssr.js" */
    entryFileName?: string;
    /**
     * Dependencies to bundle into the SSR output instead of leaving them as
     * runtime imports. Pass `true` for a fully self-contained bundle.
     * Passed to Vite's `ssr.noExternal`; unset by default.
     */
    noExternal?: true | string | RegExp | (string | RegExp)[];
}

export interface InertiaRepriseOptions {
    /** Options passed through to the Symfony Reprise plugin. */
    symfony?: Parameters<typeof Symfony>[0];
    /** Options passed through to the Inertia Vite plugin. */
    inertia?: Parameters<typeof inertia>[0];
    /**
     * Default entry points, used when no input is configured.
     * @default { app: "assets/app.js" }
     */
    input?: Record<string, string>;
    /**
     * SSR settings (`true` for the defaults), or `false` to leave SSR builds
     * untouched (the Symfony plugin then also runs for them) and to pass
     * `ssr: false` to the Inertia plugin.
     */
    ssr?: boolean | InertiaRepriseSsrOptions;
    /**
     * The directory holding the Symfony app's `.env` files, relative to the Vite
     * root. Defaults to Vite's `envDir` when set, otherwise the nearest directory
     * at or above the Vite root with both a `.env` and a `composer.json`, so a
     * bundle developed inside an app reads the app's `.env`. `false` reads none.
     */
    envDir?: string | false;
    /**
     * Extra origins the dev server allows on top of the defaults (Vite's own,
     * the origin of `DEFAULT_URI`, and `*.test`, `*.localhost` and `*.wip`
     * sites), or `false` to leave `server.cors` to Vite. A `server.cors` set in
     * your own Vite config always wins.
     */
    cors?: false | CorsOrigin | CorsOrigin[];
}

/**
 * The SSR entry file: the first SSR input, otherwise `assets/ssr.js` when it
 * exists, otherwise the first client input. Paths are relative to the Vite root.
 */
function ssrEntry(
    ssr: InertiaRepriseSsrOptions,
    defaultInput: Record<string, string>,
    root = process.cwd(),
): string | undefined {
    if (ssr.input) {
        return Object.values(ssr.input)[0];
    }

    return existsSync(resolve(root, "assets/ssr.js")) ? "assets/ssr.js" : Object.values(defaultInput)[0];
}

export default function inertiaReprise(options: InertiaRepriseOptions = {}): PluginOption[] {
    /**
     * Dev server settings: CORS origins that let the Symfony app's pages, served
     * from another origin, load scripts from the dev server. Undefined when
     * `server.cors` is configured already or CORS is turned off.
     */
    const devServer = (config: UserConfig, mode: string): UserConfig["server"] => {
        if (options.cors === false || config.server?.cors !== undefined) {
            return undefined;
        }

        const root = resolve(config.root ?? process.cwd());
        const envDir = resolveEnvDir(options.envDir, config.envDir, root);
        const { DEFAULT_URI: appUrl } = envDir ? loadSymfonyEnv(envDir, mode, ["DEFAULT_URI"]) : {};

        return { cors: { origin: corsOrigins({ appUrl, extra: options.cors }) } };
    };

    const ssr = options.ssr === false ? undefined : options.ssr === true ? {} : (options.ssr ?? {});
    const defaultInput = options.input ?? { app: "assets/app.js" };

    // The Symfony plugin is skipped for SSR builds, unless SSR is disabled.
    const symfony = ([Symfony(options.symfony)].flat(Infinity) as Plugin[]).map((plugin): Plugin => ({
        ...plugin,
        apply: (_config, env) => !ssr || !env.isSsrBuild,
    }));

    // A dev server proxied under a path prefix (see ./proxy.ts). The prefix is read
    // from the configured base before Reprise's config hook replaces it.
    const publicPath = normalizePublicPath(options.symfony?.publicPath);
    const proxy: { prefix?: string; origin?: string } = {};

    /** Runs `callback` once the dev server is listening. */
    const onListening = (server: ViteDevServer, callback: (address: AddressInfo) => void): void => {
        server.httpServer?.once("listening", () => {
            const address = server.httpServer?.address();
            if (address && typeof address !== "string") {
                callback(address);
            }
        });
    };

    return [
        {
            name: "evomark:inertia-reprise:proxy",
            enforce: "pre",
            config(config, env) {
                proxy.prefix = undefined;
                if (env.command !== "serve" || isAbsolutePublicPath(publicPath)) {
                    return;
                }

                // A base that already ends with the public path carries the prefix in front of it.
                const base = config.base;
                proxy.prefix = proxyPrefix(base?.endsWith(publicPath) ? base.slice(0, -publicPath.length) : base);
            },
            configureServer(server) {
                // Before Reprise's own listening handler: give it the prefixed origin to
                // publish, unless devServerOrigin tells it one. Runs first, being "pre".
                onListening(server, (address) => {
                    const prefix = proxy.prefix;
                    if (!prefix) {
                        return;
                    }

                    proxy.origin = server.config.server.origin;
                    if (!options.symfony?.devServerOrigin) {
                        server.config.server.origin = withPrefix(
                            proxy.origin ?? listeningOrigin(address, Boolean(server.config.server.https)),
                            prefix,
                        );
                    }
                });
            },
        },
        ...symfony,
        inertia(
            // Disabling SSR here disables it in the Inertia plugin too. Otherwise give it
            // the SSR entry, which it would not find in assets/ on its own; without one it
            // has no dev SSR endpoint.
            ssr === undefined
                ? { ...options.inertia, ssr: false }
                : { ...options.inertia, ssr: options.inertia?.ssr ?? ssrEntry(ssr, defaultInput) },
        ),
        {
            name: "evomark:inertia-reprise",
            configureServer(server) {
                // After Reprise's listening handler, which set server.origin to the origin it
                // published: Vite puts server.origin in front of base for asset URLs, and base
                // carries the prefix already, so hand Vite back the origin without it.
                onListening(server, () => {
                    if (proxy.prefix) {
                        server.config.server.origin = proxy.origin && withoutPrefix(proxy.origin, proxy.prefix);
                    }
                });
            },
            config(config, env) {
                const isSsr = ssr !== undefined && env.isSsrBuild;
                const build = config.build ?? {};
                const hasInput =
                    (config as { input?: unknown }).input !== undefined ||
                    build.rollupOptions?.input !== undefined ||
                    build.rolldownOptions?.input !== undefined;
                const ssrFallback = existsSync(resolve(config.root ?? process.cwd(), "assets/ssr.js"))
                    ? { ssr: "assets/ssr.js" }
                    : defaultInput;
                const input = hasInput ? undefined : isSsr ? (ssr.input ?? ssrFallback) : defaultInput;

                if (!isSsr) {
                    const server = env.command === "serve" ? devServer(config, env.mode) : undefined;

                    const base = proxy.prefix ? prefixedBase(proxy.prefix, publicPath) : undefined;

                    return input || server || base
                        ? { base, build: input && { rolldownOptions: { input } }, server }
                        : undefined;
                }

                return {
                    ssr: ssr.noExternal ? { noExternal: ssr.noExternal } : undefined,
                    build: {
                        outDir: ssr.outDir ?? "var/ssr",
                        // Remove stale chunks from previous builds.
                        emptyOutDir: true,
                        copyPublicDir: false,
                        rolldownOptions: {
                            input,
                            output: {
                                entryFileNames: ssr.entryFileName ?? "ssr.js",
                                chunkFileNames: "chunks/[name]-[hash].js",
                            },
                        },
                    },
                };
            },
        },
    ];
}
