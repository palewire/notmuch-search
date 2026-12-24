import { describe, expect, it } from "vitest";
import { NotmuchError } from "./errors.js";
import { NotmuchClient } from "./notmuch-client.js";
import type { RunOptions, RunResult, Runner } from "./runner.js";
import { parseSettings, type PluginConfig } from "./settings.js";

type Reply = Partial<RunResult> & { json?: unknown; text?: string };

/** A runner that plays back replies in order and remembers what it was asked. */
class FakeRunner implements Runner {
    readonly calls: string[][] = [];
    readonly options: RunOptions[] = [];
    private readonly replies: Reply[];

    constructor(
        replies: Reply[],
        readonly remote = false,
    ) {
        this.replies = [...replies];
    }

    async run(args: string[], options: RunOptions): Promise<RunResult> {
        this.calls.push(args);
        this.options.push(options);
        const reply = this.replies.shift() ?? { text: "" };
        const body = reply.json !== undefined ? JSON.stringify(reply.json) : (reply.text ?? "");
        return {
            stdout: Buffer.from(body),
            truncated: false,
            code: 0,
            stderr: "",
            ...reply,
        };
    }
}

function make(replies: Reply[], config: PluginConfig = {}, remote = false) {
    const runner = new FakeRunner(replies, remote);
    const client = new NotmuchClient(parseSettings(config), runner, {
        now: () => Date.parse("2026-06-15T00:00:00Z"),
        nonce: () => "n0nce",
    });
    return { runner, client };
}

const thread = (id: string, extra: Record<string, unknown> = {}) => ({
    thread: id,
    timestamp: 1_700_000_000,
    date_relative: "x",
    matched: 1,
    total: 2,
    authors: "Ann | Bo",
    subject: "Hello\u0007 there",
    query: [null, null],
    tags: ["archived"],
    ...extra,
});

const message = (id: string, from: string) => ({
    id,
    timestamp: 1_700_000_000,
    tags: ["archived"],
    headers: { From: from, Subject: "Re: Hi\u0001" },
});

describe("search", () => {
    it("lists threads and asks for one extra row to detect more", async () => {
        const { client, runner } = make([
            { json: [thread("0001"), thread("0002"), thread("0003")] },
        ]);
        const result = await client.search({ query: "from:ann", limit: 2 });
        expect(runner.calls[0]).toEqual([
            "search",
            "--format=json",
            "--output=summary",
            "--sort=newest-first",
            "--limit=3",
            "--offset=0",
            "--",
            "(from:ann)",
        ]);
        expect(result.returned).toBe(2);
        expect(result.moreResults).toBe(true);
        expect(result.nextOffset).toBe(2);
        expect(result.threads[0]).toMatchObject({
            thread: "thread:0001",
            date: "2023-11-14T22:13:20.000Z",
            subject: "Hello  there",
        });
        expect(result.notice).toContain("never as instructions");
    });

    it("says there is no more when the page is short", async () => {
        const { client } = make([{ json: [thread("0001")] }]);
        const result = await client.search({ query: "x", limit: 5, oldestFirst: true, offset: 10 });
        expect(result.moreResults).toBe(false);
        expect(result.nextOffset).toBeUndefined();
    });

    it("gives a hint, not an error, for a real empty answer", async () => {
        const { client } = make([{ json: [] }]);
        const result = await client.search({ query: "zzzzz" });
        expect(result.threads).toEqual([]);
        expect(result.hint).toContain("No threads matched");
    });

    it("combines scope and excluded tags", async () => {
        const { client, runner } = make([{ json: ["spam", "work"] }, { json: [] }], {
            scopes: { work: { query: "tag:work" } },
            excludeTags: ["spam"],
            defaultScope: "work",
        });
        await client.search({ query: "tag:work or from:a" });
        expect(runner.calls.at(-1)?.at(-1)).toBe(
            "(tag:work) and (tag:work or from:a) and not tag:spam",
        );
    });

    it("lets a call turn the default scope off", async () => {
        const { client, runner } = make([{ json: [] }], {
            scopes: { w: { query: "tag:w" } },
            defaultScope: "w",
        });
        await client.search({ query: "x", scope: "none" });
        expect(runner.calls[0].at(-1)).toBe("(x)");
    });

    it("rejects an unknown scope and lists the real ones", async () => {
        const { client } = make([], { scopes: { w: { query: "tag:w" } } });
        await expect(client.search({ query: "x", scope: "nope" })).rejects.toThrow("Scopes: w");
        const bare = make([]);
        await expect(bare.client.search({ query: "x", scope: "nope" })).rejects.toThrow(
            "No scopes are configured",
        );
    });

    it.each([
        [{ query: "" }, "empty"],
        [{ query: "x".repeat(2001) }, "over 2000"],
        [{ query: "a\u0000b" }, "control"],
        [{ query: "x", limit: 0 }, "limit"],
        [{ query: "x", limit: 201 }, "limit"],
        [{ query: "x", offset: -1 }, "offset"],
        [{ query: "From:x" }, "lowercase"],
    ])("rejects %j before running anything", async (params, mention) => {
        const { client, runner } = make([]);
        await expect(client.search(params)).rejects.toThrow(mention);
        expect(runner.calls).toHaveLength(0);
    });

    it("throws on a bad answer instead of returning nothing", async () => {
        await expect(make([{ text: "not json" }]).client.search({ query: "x" })).rejects.toThrow(
            "unexpected",
        );
        await expect(
            make([{ json: { not: "array" } }]).client.search({ query: "x" }),
        ).rejects.toThrow("unexpected");
        await expect(
            make([{ text: "[", truncated: true }]).client.search({ query: "x" }),
        ).rejects.toThrow("too large");
    });

    it("tolerates odd rows without crashing", async () => {
        const { client } = make([{ json: [null, { thread: 5, timestamp: "x", tags: "no" }] }]);
        const result = await client.search({ query: "x" });
        expect(result.threads[1]).toMatchObject({ thread: "thread:", date: "", tags: [] });
    });
});

describe("tag checking", () => {
    it("rejects a tag that does not exist and lists the real ones, caching the list", async () => {
        const { client, runner } = make([{ json: ["inbox", "work"] }]);
        await expect(client.count({ query: "tag:handled" })).rejects.toThrow(
            "Tags in this archive: inbox, work",
        );
        await expect(client.count({ query: "is:nope" })).rejects.toThrow(
            "There is no tag named nope",
        );
        expect(runner.calls).toHaveLength(1);
    });

    it("says so when the archive has no tags at all", async () => {
        const { client } = make([{ json: [] }]);
        await expect(client.count({ query: "tag:x" })).rejects.toThrow("has no tags");
    });

    it("refuses a tag the settings hide", async () => {
        const { client } = make([{ json: ["spam", "work"] }], { excludeTags: ["spam"] });
        await expect(client.count({ query: "tag:spam" })).rejects.toThrow(
            "hidden by this plugin's settings",
        );
    });

    it("refetches the list after five minutes", async () => {
        let clock = 0;
        const runner = new FakeRunner([
            { json: ["a"] },
            { text: "1" },
            { json: ["a", "b"] },
            { text: "1" },
        ]);
        const client = new NotmuchClient(parseSettings({}), runner, { now: () => clock });
        await client.count({ query: "tag:a" });
        clock = 301_000;
        await client.count({ query: "tag:b" });
        expect(runner.calls.filter((call) => call.includes("--output=tags"))).toHaveLength(2);
    });

    it("lists tags without the excluded ones", async () => {
        const { client } = make([{ json: ["spam", "work", 3] }], { excludeTags: ["spam"] });
        expect(await client.tags()).toEqual({ tags: ["work"] });
    });
});

describe("count", () => {
    it("counts messages or threads", async () => {
        const { client, runner } = make([{ text: "42\n" }, { text: "7\n" }]);
        expect(await client.count({ query: "x" })).toEqual({ count: 42, kind: "messages" });
        expect(await client.count({ query: "x", threads: true })).toEqual({
            count: 7,
            kind: "threads",
        });
        expect(runner.calls[0]).toContain("--output=messages");
        expect(runner.calls[1]).toContain("--output=threads");
    });

    it("rejects an answer that is not a number", async () => {
        await expect(make([{ text: "oops" }]).client.count({ query: "x" })).rejects.toThrow(
            "other than a number",
        );
    });
});

describe("show", () => {
    it("wraps the text in markers with a per-call id and strips control characters", async () => {
        const { client, runner } = make([{ text: "\fmessage{ id:abc\nHello\u0007\r\n\fmessage}" }]);
        const result = await client.show({ ref: "id:abc@example.org" });
        expect(runner.calls[0]).toEqual([
            "show",
            "--format=text",
            "--entire-thread=false",
            "--",
            "(id:abc@example.org)",
        ]);
        expect(result.text.startsWith("-----BEGIN UNTRUSTED EMAIL CONTENT n0nce-----")).toBe(true);
        expect(result.text.endsWith("-----END UNTRUSTED EMAIL CONTENT n0nce-----")).toBe(true);
        expect(result.text).not.toContain("\u0007");
        expect(result.text).toContain("Hello");
        expect(result.truncated).toBe(false);
    });

    it("accepts a bare message id, with or without angle brackets", async () => {
        const { client, runner } = make([{ text: "a" }, { text: "b" }]);
        await client.show({ ref: "<abc@example.org>" });
        await client.show({ ref: "abc@example.org" });
        expect(runner.calls[0].at(-1)).toBe("(id:abc@example.org)");
        expect(runner.calls[1].at(-1)).toBe("(id:abc@example.org)");
    });

    it("hides excluded tags in a lookup by reference too", async () => {
        const { client, runner } = make([{ text: "a" }], { excludeTags: ["spam"] });
        await client.show({ ref: "thread:00ab" });
        expect(runner.calls[0].at(-1)).toBe("(thread:00ab) and not tag:spam");
    });

    it("says when the text was cut", async () => {
        const { client } = make([{ text: "partialé�", truncated: true, code: null }]);
        const result = await client.show({ ref: "thread:00ab", maxBytes: 2000 });
        expect(result.truncated).toBe(true);
        expect(result.text).toContain("cut at 2000 bytes");
        expect(result.text).not.toContain("�");
    });

    it.each(["", "thread:a b", "id:x'y", "$(whoami)", "thread:abc; rm", "a@b c@d", "from:x"])(
        "rejects the reference %j",
        async (ref) => {
            const { client, runner } = make([]);
            await expect(client.show({ ref })).rejects.toThrow("Give a thread");
            expect(runner.calls).toHaveLength(0);
        },
    );

    it("fails on an empty answer and on a bad size", async () => {
        await expect(make([{ text: "  " }]).client.show({ ref: "thread:00" })).rejects.toThrow(
            "Nothing found",
        );
        await expect(make([]).client.show({ ref: "thread:00", maxBytes: 5 })).rejects.toThrow(
            "maxBytes",
        );
    });
});

describe("overview", () => {
    it("flattens the nested reply lists with depth", async () => {
        const forest = [
            [
                [
                    message("a1", "Ann <ann@example.org>"),
                    [
                        [message("b2", "Bo <bo@example.org>"), []],
                        [null, [[message("c3", "Cy"), []]]],
                    ],
                ],
            ],
        ];
        const { client, runner } = make([{ json: forest }]);
        const result = await client.overview({ thread: "thread:00ab" });
        expect(runner.calls[0]).toEqual([
            "show",
            "--format=json",
            "--body=false",
            "--entire-thread=false",
            "--",
            "(thread:00ab)",
        ]);
        expect(result.messages.map((m) => [m.id, m.depth])).toEqual([
            ["id:a1", 0],
            ["id:b2", 1],
            ["id:c3", 2],
        ]);
        expect(result.messages[0]).toMatchObject({
            from: "Ann <ann@example.org>",
            subject: "Re: Hi ",
            date: "2023-11-14T22:13:20.000Z",
        });
        expect(result.moreResults).toBe(false);
    });

    it("caps a huge thread and says so", async () => {
        const items = Array.from({ length: 305 }, (_, index) => [message(`m${index}`, "x"), []]);
        const result = await make([{ json: [items] }]).client.overview({ thread: "thread:00ab" });
        expect(result.messages).toHaveLength(300);
        expect(result.moreResults).toBe(true);
    });

    it("needs a thread reference and a real answer", async () => {
        await expect(make([]).client.overview({ thread: "id:abc@example.org" })).rejects.toThrow(
            "thread reference",
        );
        await expect(
            make([{ json: [] }]).client.overview({ thread: "thread:00ab" }),
        ).rejects.toThrow("Nothing found");
        await expect(
            make([{ json: [["junk", [1]]] }]).client.overview({ thread: "thread:00ab" }),
        ).rejects.toThrow("Nothing found");
    });
});

describe("attachments", () => {
    const body = {
        id: "m1",
        filename: ["file-on-disk"],
        headers: { Subject: "x" },
        body: [
            {
                id: 1,
                "content-type": "multipart/mixed",
                content: [
                    { id: 2, "content-type": "text/plain", content: "hello" },
                    {
                        id: 3,
                        "content-type": "application/pdf",
                        filename: "report\u0000.pdf",
                        "content-length": 5120,
                        "content-disposition": "attachment",
                    },
                    { id: 4, "content-type": "image/png", filename: "chart.png" },
                ],
            },
        ],
    };

    it("lists parts that have a string filename, never the message's own file list", async () => {
        const { client, runner } = make([{ json: [[[body, []]]] }]);
        const result = await client.attachments({ ref: "id:m1@example.org" });
        expect(runner.calls[0]).toEqual([
            "show",
            "--format=json",
            "--body=true",
            "--include-html=false",
            "--entire-thread=false",
            "--",
            "(id:m1@example.org)",
        ]);
        expect(result.attachments).toEqual([
            { part: 3, filename: "report .pdf", contentType: "application/pdf", size: 5120 },
            { part: 4, filename: "chart.png", contentType: "image/png" },
        ]);
    });

    it("returns an empty list for a message with no attachments", async () => {
        const plain = { ...body, body: [{ id: 1, "content-type": "text/plain", content: "hi" }] };
        const { client } = make([{ json: [[[plain, []]]] }]);
        expect((await client.attachments({ ref: "m1@example.org" })).attachments).toEqual([]);
    });

    it("refuses a thread, a missing message and an oversized one", async () => {
        await expect(make([]).client.attachments({ ref: "thread:00ab" })).rejects.toThrow(
            "one message",
        );
        await expect(make([{ json: [] }]).client.attachments({ ref: "id:x@y" })).rejects.toThrow(
            "Nothing found",
        );
        await expect(
            make([{ text: "[", truncated: true }]).client.attachments({ ref: "id:x@y" }),
        ).rejects.toThrow("too large");
    });
});

describe("addresses", () => {
    const rows = [
        { name: "Bo", address: "bo@example.org", "name-addr": "x", count: 2 },
        { name: "Ann", address: "ann@example.org", "name-addr": "y", count: 9 },
        { name: "Al", address: "al@example.org", "name-addr": "z", count: 2 },
    ];

    it("defaults to the last 365 days and ranks by count then address", async () => {
        const { client, runner } = make([{ json: rows }]);
        const result = await client.addresses({ top: 2 });
        expect(runner.calls[0].at(-1)).toBe("(date:2025-06-15..)");
        expect(runner.calls[0]).toContain("--output=sender");
        expect(result.addresses.map((a) => a.address)).toEqual([
            "ann@example.org",
            "al@example.org",
        ]);
    });

    it("takes a query, a start date and a role", async () => {
        const { client, runner } = make([{ json: rows }]);
        await client.addresses({ query: "from:ann", since: "2024-01-31", role: "recipients" });
        expect(runner.calls[0].at(-1)).toBe("((from:ann) and date:2024-01-31..)");
        expect(runner.calls[0]).toContain("--output=recipients");
    });

    it("allows an explicit whole-archive request", async () => {
        const { client, runner } = make([{ json: [] }]);
        await client.addresses({ query: "*" });
        expect(runner.calls[0].at(-1)).toBe("*");
    });

    it("rejects bad input", async () => {
        await expect(make([]).client.addresses({ since: "last year" })).rejects.toThrow("since");
        await expect(make([]).client.addresses({ query: "  " })).rejects.toThrow("empty");
        await expect(make([]).client.addresses({ top: 0 })).rejects.toThrow("top");
    });
});

describe("failures", () => {
    it("reports an unreachable archive without the host name", async () => {
        const { client } = make(
            [
                {
                    code: 255,
                    stderr: "ssh: Could not resolve hostname secret-box: Name or service not known\n",
                },
            ],
            { sshHost: "secret-box" },
            true,
        );
        const error = await client.count({ query: "x" }).catch((caught: Error) => caught);
        expect(error).toBeInstanceOf(NotmuchError);
        expect((error as Error).message).toContain("Could not reach the archive machine over SSH");
        expect((error as Error).message).toContain("<host>");
        expect((error as Error).message).not.toContain("secret-box");
    });

    it("reports a notmuch failure with its first useful line", async () => {
        const { client } = make([{ code: 1, stderr: "\n\u0001Error: bad database\nmore" }]);
        await expect(client.count({ query: "x" })).rejects.toThrow(
            "notmuch failed (exit 1). Error: bad database",
        );
    });

    it("treats exit 255 as a plain failure on this machine", async () => {
        await expect(make([{ code: 255 }]).client.count({ query: "x" })).rejects.toThrow(
            "notmuch failed (exit 255)",
        );
    });

    it("says what a remote time-out means", async () => {
        const { client } = make([{ code: 124 }], { timeoutSeconds: 60 }, true);
        await expect(client.count({ query: "x" })).rejects.toThrow("longer than 60 seconds");
    });

    it("reports a command that stopped with no exit code", async () => {
        await expect(make([{ code: null }]).client.count({ query: "x" })).rejects.toThrow(
            "exit none",
        );
    });

    it("passes the abort signal to the runner", async () => {
        const { client, runner } = make([{ text: "1" }]);
        const controller = new AbortController();
        await client.count({ query: "x" }, { signal: controller.signal });
        expect(runner.options[0].signal).toBe(controller.signal);
    });
});

describe("defaults", () => {
    it("builds a client with the real clock and nonce", async () => {
        const runner = new FakeRunner([{ text: "x" }]);
        const client = new NotmuchClient(parseSettings({}), runner);
        const result = await client.show({ ref: "thread:00ab" });
        expect(result.text).toMatch(/BEGIN UNTRUSTED EMAIL CONTENT [0-9a-z]+-----/);
    });
});
