import { describe, expect, it } from "vitest";
import {
    isAbsolutePublicPath,
    listeningOrigin,
    normalizePublicPath,
    prefixedBase,
    proxyPrefix,
    withPrefix,
    withoutPrefix,
} from "../src/proxy";

describe("proxyPrefix", () => {
    it("reads the prefix from an absolute base", () => {
        expect(proxyPrefix("/@lerd-vite/")).toBe("/@lerd-vite");
        expect(proxyPrefix("/a/b")).toBe("/a/b");
    });

    it.each([undefined, "", "/", "./", "build/", "//cdn.example.com/", "https://cdn.example.com/"])(
        "finds no prefix in %s",
        (base) => expect(proxyPrefix(base)).toBeUndefined(),
    );
});

describe("public paths", () => {
    it("normalises like Reprise", () => {
        expect(normalizePublicPath(undefined)).toBe("/build/");
        expect(normalizePublicPath("/assets")).toBe("/assets/");
        expect(normalizePublicPath("/assets//")).toBe("/assets/");
    });

    it("puts the prefix in front", () => {
        expect(prefixedBase("/@lerd-vite", "/build/")).toBe("/@lerd-vite/build/");
        expect(prefixedBase("/@lerd-vite", "/bundles/x/build")).toBe("/@lerd-vite/bundles/x/build/");
    });

    it("detects absolute public paths", () => {
        expect(isAbsolutePublicPath("https://cdn.example.com/build/")).toBe(true);
        expect(isAbsolutePublicPath("//cdn.example.com/build/")).toBe(true);
        expect(isAbsolutePublicPath("/build/")).toBe(false);
    });
});

describe("origins", () => {
    it("adds the prefix once", () => {
        expect(withPrefix("http://app.test", "/@lerd-vite")).toBe("http://app.test/@lerd-vite");
        expect(withPrefix("http://app.test/", "/@lerd-vite")).toBe("http://app.test/@lerd-vite");
        expect(withPrefix("http://app.test/@lerd-vite", "/@lerd-vite")).toBe("http://app.test/@lerd-vite");
    });

    it("removes a trailing prefix only", () => {
        expect(withoutPrefix("http://app.test/@lerd-vite/", "/@lerd-vite")).toBe("http://app.test");
        expect(withoutPrefix("http://app.test", "/@lerd-vite")).toBe("http://app.test");
    });

    it("derives the listening origin as Reprise does", () => {
        expect(listeningOrigin({ address: "0.0.0.0", family: "IPv4", port: 5173 }, false)).toBe(
            "http://localhost:5173",
        );
        expect(listeningOrigin({ address: "::1", family: "IPv6", port: 5173 }, true)).toBe("https://[::1]:5173");
        expect(listeningOrigin({ address: "127.0.0.1", family: "IPv4", port: 80 }, false)).toBe("http://127.0.0.1:80");
    });
});
