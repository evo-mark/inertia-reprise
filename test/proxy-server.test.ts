import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, resolveConfig, type InlineConfig, type ViteDevServer } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import inertiaReprise, { type InertiaRepriseOptions } from "../src/vite";

/**
 * Starts a real dev server for a tiny app, as a proxy such as Lerd would
 * configure it, and reports what the browser and Symfony would see.
 */

const servers: ViteDevServer[] = [];

afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()));
});

function app() {
    const root = mkdtempSync(join(tmpdir(), "ir-proxy-"));
    mkdirSync(join(root, "assets"));
    writeFileSync(join(root, "assets", "app.js"), 'import logo from "./logo.png";\nexport default logo;\n');
    writeFileSync(join(root, "assets", "logo.png"), "png");
    return root;
}

async function serve(config: InlineConfig, options: InertiaRepriseOptions = {}) {
    const root = app();
    const outputPath = join(root, "public", "build");
    const server = await createServer({
        root,
        configFile: false,
        logLevel: "silent",
        ...config,
        server: { host: "127.0.0.1", port: 0, ws: false, ...config.server },
        plugins: [inertiaReprise({ ssr: false, ...options, symfony: { outputPath, ...options.symfony } })],
    });
    servers.push(server);
    await server.listen();

    const entrypoints = JSON.parse(readFileSync(join(outputPath, "entrypoints.json"), "utf8"));
    const appModule = await server.transformRequest("/assets/app.js");
    const logo = await server.transformRequest("/assets/logo.png?import");
    const port = (server.httpServer!.address() as { port: number }).port;

    return {
        port,
        base: server.config.base,
        serverOrigin: server.config.server.origin,
        devOrigin: entrypoints.devServer.origin as string,
        entry: entrypoints.entryPoints.app.js[0] as string,
        importPath: appModule!.code.match(/from "([^"]+logo\.png[^"]*)"/)?.[1],
        logoUrl: logo!.code.match(/export default "([^"]+)"/)?.[1],
    };
}

describe("dev server behind a path-prefix proxy", () => {
    const lerd = { base: "/@lerd-vite/", server: { origin: "http://app.test" } };

    it("keeps the prefix in base, entrypoints and asset URLs, each once", async () => {
        const result = await serve(lerd);

        expect(result.base).toBe("/@lerd-vite/build/");
        expect(result.devOrigin).toBe("http://app.test/@lerd-vite");
        expect(result.entry).toBe("http://app.test/@lerd-vite/build/assets/app.js");
        expect(result.importPath).toBe("/@lerd-vite/build/assets/logo.png?import");
        expect(result.logoUrl).toBe("http://app.test/@lerd-vite/build/assets/logo.png");
        expect(result.serverOrigin).toBe("http://app.test");
    });

    it("gives the same result with devServerOrigin set explicitly", async () => {
        const result = await serve(lerd, { symfony: { devServerOrigin: "http://app.test/@lerd-vite" } });

        expect(result.devOrigin).toBe("http://app.test/@lerd-vite");
        expect(result.entry).toBe("http://app.test/@lerd-vite/build/assets/app.js");
        expect(result.logoUrl).toBe("http://app.test/@lerd-vite/build/assets/logo.png");
        expect(result.serverOrigin).toBe("http://app.test");
    });

    it("uses the listening address when there is no server.origin", async () => {
        const result = await serve({ base: "/@proxy/" });

        expect(result.devOrigin).toBe(`http://127.0.0.1:${result.port}/@proxy`);
        expect(result.entry).toBe(`http://127.0.0.1:${result.port}/@proxy/build/assets/app.js`);
        expect(result.logoUrl).toBe("/@proxy/build/assets/logo.png");
        expect(result.serverOrigin).toBeUndefined();
    });

    it("follows a custom public path", async () => {
        const result = await serve(lerd, { symfony: { publicPath: "/bundles/x/build" } });

        expect(result.base).toBe("/@lerd-vite/bundles/x/build/");
        expect(result.entry).toBe("http://app.test/@lerd-vite/bundles/x/build/assets/app.js");
    });

    it("accepts a base that already ends with the public path", async () => {
        const result = await serve({ ...lerd, base: "/@lerd-vite/build/" });

        expect(result.base).toBe("/@lerd-vite/build/");
        expect(result.logoUrl).toBe("http://app.test/@lerd-vite/build/assets/logo.png");
    });
});

describe("dev server without a proxy", () => {
    it("is left as Reprise sets it up", async () => {
        const result = await serve({});

        expect(result.base).toBe("/build/");
        expect(result.devOrigin).toBe(`http://127.0.0.1:${result.port}`);
        expect(result.entry).toBe(`http://127.0.0.1:${result.port}/build/assets/app.js`);
        expect(result.logoUrl).toBe(`http://127.0.0.1:${result.port}/build/assets/logo.png`);
    });
});

describe("builds", () => {
    it("ignore a configured base prefix", async () => {
        const config = await resolveConfig(
            {
                root: app(),
                configFile: false,
                logLevel: "silent",
                base: "/@lerd-vite/",
                plugins: [inertiaReprise({ ssr: false })],
            },
            "build",
        );

        expect(config.base).toBe("/build/");
    });
});
