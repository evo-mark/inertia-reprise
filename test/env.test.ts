import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findEnvDir, loadSymfonyEnv, resolveEnvDir } from "../src/env";

/** A temporary Symfony app: `.env` + `composer.json`, with a bundle package inside. */
function app(files: Record<string, string> = {}) {
    const root = mkdtempSync(join(tmpdir(), "ir-env-"));
    const bundle = join(root, "packages", "bundle");
    mkdirSync(join(bundle, "assets"), { recursive: true });
    writeFileSync(join(root, "composer.json"), "{}");
    writeFileSync(join(root, ".env"), "DEFAULT_URI=http://app.test\n");
    writeFileSync(join(bundle, "composer.json"), "{}");
    for (const [name, contents] of Object.entries(files)) {
        writeFileSync(join(root, name), contents);
    }
    return { root, bundle };
}

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("findEnvDir", () => {
    it("finds the app root from the app itself", () => {
        const { root } = app();
        expect(findEnvDir(root)).toBe(root);
    });

    it("walks up from a bundle inside the app", () => {
        const { root, bundle } = app();
        expect(findEnvDir(join(bundle, "assets"))).toBe(root);
    });

    it("skips a .env without a composer.json beside it", () => {
        const { root, bundle } = app();
        const nested = join(bundle, "js");
        mkdirSync(nested);
        writeFileSync(join(nested, ".env"), "");
        expect(findEnvDir(nested)).toBe(root);
    });

    it("returns undefined when there is no app above", () => {
        expect(findEnvDir(mkdtempSync(join(tmpdir(), "ir-none-")))).toBeUndefined();
    });
});

describe("resolveEnvDir", () => {
    it("resolves the envDir option against the root", () => {
        const { root, bundle } = app();
        expect(resolveEnvDir("../..", undefined, bundle)).toBe(root);
    });

    it("falls back to Vite's envDir, then to the search", () => {
        const { root, bundle } = app();
        expect(resolveEnvDir(undefined, "config", root)).toBe(join(root, "config"));
        expect(resolveEnvDir(undefined, undefined, bundle)).toBe(root);
        expect(resolveEnvDir(undefined, false, bundle)).toBe(root);
    });

    it("returns undefined for false", () => {
        const { root } = app();
        expect(resolveEnvDir(false, "config", root)).toBeUndefined();
    });
});

describe("loadSymfonyEnv", () => {
    it("reads Symfony's env file for the Vite mode, with .local overrides", () => {
        const { root } = app({
            ".env.dev": "DEFAULT_URI=http://dev.test\n",
            ".env.dev.local": "DEFAULT_URI=http://mine.test\n",
            ".env.prod": "DEFAULT_URI=https://example.com\n",
        });
        expect(loadSymfonyEnv(root, "development", ["DEFAULT_URI"])).toEqual({ DEFAULT_URI: "http://mine.test" });
        expect(loadSymfonyEnv(root, "production", ["DEFAULT_URI"])).toEqual({ DEFAULT_URI: "https://example.com" });
        expect(loadSymfonyEnv(root, "staging", ["DEFAULT_URI"])).toEqual({ DEFAULT_URI: "http://app.test" });
    });

    it("returns only the exact keys asked for", () => {
        const { root } = app({ ".env.local": "DEFAULT_URI_EXTRA=x\nAPP_SECRET=s\n" });
        expect(loadSymfonyEnv(root, "development", ["DEFAULT_URI"])).toEqual({ DEFAULT_URI: "http://app.test" });
    });

    it("lets real environment variables win", () => {
        const { root } = app();
        vi.stubEnv("DEFAULT_URI", "http://from-env.test");
        expect(loadSymfonyEnv(root, "development", ["DEFAULT_URI"])).toEqual({ DEFAULT_URI: "http://from-env.test" });
    });

    it("returns nothing when the key is unset", () => {
        const root = mkdtempSync(join(tmpdir(), "ir-empty-"));
        expect(loadSymfonyEnv(root, "development", ["DEFAULT_URI"])).toEqual({});
    });
});
