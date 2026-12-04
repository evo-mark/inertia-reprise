import { defaultAllowedOrigins } from "vite";
import { describe, expect, it } from "vitest";
import { corsOrigins, LOCAL_DEV_ORIGINS, originOf } from "../src/cors";

/** Whether `origin` is allowed by any entry, matching as Vite's cors middleware does. */
function allows(origins: (string | RegExp)[], origin: string): boolean {
    return origins.some((o) => (typeof o === "string" ? o === origin : o.test(origin)));
}

describe("originOf", () => {
    it("keeps scheme, host and port only", () => {
        expect(originOf("https://example.com:8443/admin?x=1")).toBe("https://example.com:8443");
        expect(originOf("http://app.test/")).toBe("http://app.test");
    });

    it("ignores missing, relative and non-http URLs", () => {
        expect(originOf(undefined)).toBeUndefined();
        expect(originOf("")).toBeUndefined();
        expect(originOf("/admin")).toBeUndefined();
        expect(originOf("file:///tmp")).toBeUndefined();
    });
});

describe("LOCAL_DEV_ORIGINS", () => {
    it.each(["http://app.test", "https://my.app.test:8443", "http://app.localhost", "https://app.wip"])(
        "allows %s",
        (origin) => expect(LOCAL_DEV_ORIGINS.test(origin)).toBe(true),
    );

    it.each(["https://example.com", "http://test", "http://app.test.evil.com", "http://app.test/path"])(
        "rejects %s",
        (origin) => expect(LOCAL_DEV_ORIGINS.test(origin)).toBe(false),
    );
});

describe("corsOrigins", () => {
    it("starts from Vite's defaults and local dev domains", () => {
        expect(corsOrigins()).toEqual([defaultAllowedOrigins, LOCAL_DEV_ORIGINS]);
        expect(allows(corsOrigins(), "http://127.0.0.1:8000")).toBe(true);
        expect(allows(corsOrigins(), "https://example.com")).toBe(false);
    });

    it("adds the app URL's origin", () => {
        const origins = corsOrigins({ appUrl: "https://staging.example.com/app" });
        expect(origins).toContain("https://staging.example.com");
        expect(allows(origins, "https://staging.example.com")).toBe(true);
    });

    it("skips an unusable app URL", () => {
        expect(corsOrigins({ appUrl: "not a url" })).toHaveLength(2);
    });

    it("adds extra origins", () => {
        expect(corsOrigins({ extra: "https://a.example" })).toContain("https://a.example");
        expect(corsOrigins({ extra: [/b\.example/, "https://c.example"] }).slice(2)).toEqual([
            /b\.example/,
            "https://c.example",
        ]);
    });
});
