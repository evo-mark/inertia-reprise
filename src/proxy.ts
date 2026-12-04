import type { AddressInfo } from "node:net";

/**
 * Support for a dev server that a reverse proxy serves under a path prefix,
 * e.g. Lerd, which proxies `http://site.test/@lerd-vite/` to Vite and sets
 * Vite's `base` to `/@lerd-vite/` and `server.origin` to `http://site.test`.
 *
 * Symfony Reprise replaces `base` with its public path (`/build/`) and later
 * writes its dev origin into `server.origin`, which Vite puts in front of
 * `base` for asset URLs. Three values have to agree instead:
 *
 * | Read by                                   | Needs                          |
 * | ----------------------------------------- | ------------------------------ |
 * | Vite's `base` (import paths in modules)   | `/@lerd-vite/build/`           |
 * | Vite's `server.origin` (asset URLs)       | `http://site.test`             |
 * | Reprise's dev origin (entrypoints, SSR)   | `http://site.test/@lerd-vite`  |
 *
 * NOTE: the origin handling relies on Reprise (1.4) reading `server.origin`
 * in its own `listening` handler and writing its dev origin back to it there.
 */

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "0000:0000:0000:0000:0000:0000:0000:0000"]);

function trimTrailingSlash(value: string): string {
    return value.replace(/\/+$/, "");
}

export function isAbsolutePublicPath(publicPath: string): boolean {
    return publicPath.includes("://") || publicPath.startsWith("//");
}

/**
 * The path prefix a configured Vite `base` stands for, without a trailing
 * slash (`/@lerd-vite/` → `/@lerd-vite`), or undefined when there is none:
 * no base, `/`, a relative base (`./`) or a full URL.
 */
export function proxyPrefix(base: string | undefined): string | undefined {
    if (!base || !base.startsWith("/") || base.startsWith("//")) {
        return undefined;
    }

    const prefix = trimTrailingSlash(base);
    return prefix === "" ? undefined : prefix;
}

/**
 * Reprise's public path as it normalises it: one trailing slash, `/build/` by
 * default.
 */
export function normalizePublicPath(publicPath: string | undefined): string {
    return `${trimTrailingSlash(publicPath ?? "/build/")}/`;
}

/** The dev server's `base`: the proxy prefix in front of the public path. */
export function prefixedBase(prefix: string, publicPath: string): string {
    return `${prefix}${normalizePublicPath(publicPath)}`;
}

/** `origin` with `prefix` appended, unless it already ends with it. */
export function withPrefix(origin: string, prefix: string): string {
    const bare = trimTrailingSlash(origin);
    return bare.endsWith(prefix) ? bare : `${bare}${prefix}`;
}

/** `origin` without a trailing `prefix`. */
export function withoutPrefix(origin: string, prefix: string): string {
    const bare = trimTrailingSlash(origin);
    return bare.endsWith(prefix) ? bare.slice(0, -prefix.length) : bare;
}

/**
 * The origin Reprise falls back to when neither `devServerOrigin` nor
 * `server.origin` is set: the address the server is listening on.
 */
export function listeningOrigin(address: AddressInfo, https: boolean): string {
    const host = WILDCARD_HOSTS.has(address.address)
        ? "localhost"
        : address.address.includes(":")
          ? `[${address.address}]`
          : address.address;

    return `${https ? "https" : "http"}://${host}:${address.port}`;
}
