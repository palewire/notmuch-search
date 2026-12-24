import { describe, expect, it } from "vitest";
import { NotmuchError } from "./errors.js";
import { hasControlCharacter, parseSettings } from "./settings.js";

describe("parseSettings", () => {
    it("fills in defaults for an empty config", () => {
        const settings = parseSettings(undefined);
        expect(settings).toMatchObject({
            notmuchBinary: "notmuch",
            timeoutSeconds: 120,
            excludeTags: [],
            scopes: {},
        });
        expect(settings.sshHost).toBeUndefined();
    });

    it("reads a full config", () => {
        const settings = parseSettings({
            sshHost: " box ",
            notmuchConfig: "/etc/nm config",
            notmuchBinary: "/usr/bin/notmuch",
            timeoutSeconds: 30,
            excludeTags: ["spam", "deleted"],
            scopes: { work: { query: "tag:work", description: "Work mail" } },
            defaultScope: "work",
            extraPrefixes: ["List"],
        });
        expect(settings.sshHost).toBe("box");
        expect(settings.scopes.work).toEqual({ query: "tag:work", description: "Work mail" });
        expect(settings.defaultScope).toBe("work");
        expect(settings.extraPrefixes).toEqual(["List"]);
    });

    it("treats blank text as unset", () => {
        expect(parseSettings({ sshHost: "  ", notmuchConfig: "" }).sshHost).toBeUndefined();
    });

    it.each([
        [{ sshHost: "-oProxyCommand=x" }, "sshHost"],
        [{ sshHost: "a b" }, "sshHost"],
        [{ sshHost: "bo\nx" }, "sshHost"],
        [{ notmuchConfig: "/x\u0000y" }, "notmuchConfig"],
        [{ timeoutSeconds: 0 }, "timeoutSeconds"],
        [{ timeoutSeconds: 901 }, "timeoutSeconds"],
        [{ timeoutSeconds: 1.5 }, "timeoutSeconds"],
        [{ excludeTags: ["a b"] }, "excludeTags"],
        [{ excludeTags: "spam" as unknown as string[] }, "excludeTags"],
        [{ extraPrefixes: ["1x"] }, "extraPrefixes"],
        [{ scopes: { "bad name": { query: "x" } } }, "scope name"],
        [{ scopes: { none: { query: "x" } } }, "scope name"],
        [{ scopes: { a: { query: "  " } } }, "needs a query"],
        [{ defaultScope: "missing" }, "defaultScope"],
        [{ sshHost: 5 as unknown as string }, "sshHost"],
    ])("rejects %j", (config, mention) => {
        expect(() => parseSettings(config)).toThrow(NotmuchError);
        expect(() => parseSettings(config)).toThrow(mention);
    });

    it("never repeats a bad value in its message", () => {
        expect(() => parseSettings({ sshHost: "-oSECRETVALUE" })).not.toThrow(/SECRETVALUE/);
    });
});

describe("hasControlCharacter", () => {
    it("spots newlines, nulls and delete", () => {
        expect(hasControlCharacter("a\nb")).toBe(true);
        expect(hasControlCharacter("a\u007f")).toBe(true);
        expect(hasControlCharacter("plain text")).toBe(false);
    });
});
