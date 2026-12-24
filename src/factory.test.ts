import { beforeEach, describe, expect, it } from "vitest";
import { NotmuchError } from "./errors.js";
import { clientFor, resetClients } from "./factory.js";

describe("clientFor", () => {
    beforeEach(() => resetClients());

    it("reuses a client for the same config and builds another for a new one", () => {
        const first = clientFor({ sshHost: "box" });
        expect(clientFor({ sshHost: "box" })).toBe(first);
        expect(clientFor({ sshHost: "other" })).not.toBe(first);
        expect(clientFor(undefined)).toBe(clientFor({}));
    });

    it("throws on a malformed config", () => {
        expect(() => clientFor({ sshHost: "-x" })).toThrow(NotmuchError);
    });
});
