import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import plugin from "./index.js";

const manifest = JSON.parse(
    readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"),
) as {
    contracts: { tools: string[] };
    skills: string[];
    configSchema: { properties: Record<string, unknown> };
};

describe("plugin wiring", () => {
    it("loads", () => {
        expect(plugin).toBeDefined();
    });

    it("declares exactly the seven read-only tools", () => {
        expect(manifest.contracts.tools).toEqual([
            "mail_search",
            "mail_count",
            "mail_show",
            "mail_overview",
            "mail_addresses",
            "mail_tags",
            "mail_attachments",
        ]);
    });

    it("has no tool that could write, send or delete", () => {
        for (const name of manifest.contracts.tools) {
            expect(name).not.toMatch(/send|tag_|write|delete|move|draft|reply|forward|export|sync/);
        }
    });

    it("bundles its skill and takes its settings through the config", () => {
        expect(manifest.skills).toEqual(["./skills"]);
        expect(Object.keys(manifest.configSchema.properties).toSorted()).toEqual([
            "defaultScope",
            "excludeTags",
            "extraPrefixes",
            "notmuchBinary",
            "notmuchConfig",
            "scopes",
            "sshHost",
            "timeoutSeconds",
        ]);
    });
});
