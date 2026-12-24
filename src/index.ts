import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { Type } from "typebox";
import { clientFor } from "./factory.js";
import {
    DEFAULT_LIMIT,
    DEFAULT_SHOW_BYTES,
    DEFAULT_TOP,
    MAX_LIMIT,
    MAX_SHOW_BYTES,
    MAX_TOP,
} from "./notmuch-client.js";

const query = Type.String({
    description:
        "A notmuch query, such as from:alice and date:2024-01-01..2024-06-30 and invoice. Prefixes are lowercase. Dates are date:2024-01-31.. or date:2023..2024, not words like 'last year'.",
});
const scope = Type.Optional(
    Type.String({
        description:
            "A configured scope name, which narrows the search to a saved base query. Use none for no scope.",
    }),
);

export default defineToolPlugin({
    id: "notmuch-search",
    name: "Notmuch Search",
    description:
        "Search a notmuch email archive, on this machine or over SSH. Read-only: it never sends, tags, moves or deletes mail.",
    // contracts.tools lets OpenClaw load the plugin only when one of its tools is needed.
    activation: { onStartup: false },
    configSchema: Type.Object(
        {
            sshHost: Type.Optional(
                Type.String({
                    description:
                        "SSH alias or host name of the machine that runs notmuch. Leave out to use notmuch on this machine.",
                }),
            ),
            notmuchConfig: Type.Optional(
                Type.String({
                    description:
                        "Path of the notmuch config file, on the machine that runs notmuch.",
                }),
            ),
            notmuchBinary: Type.Optional(
                Type.String({ description: "The notmuch program. Default: notmuch." }),
            ),
            timeoutSeconds: Type.Optional(
                Type.Integer({
                    minimum: 1,
                    maximum: 900,
                    description: "Seconds to wait for one command. Default 120.",
                }),
            ),
            excludeTags: Type.Optional(
                Type.Array(Type.String(), {
                    description:
                        "Messages with these tags are left out of every result, such as spam.",
                }),
            ),
            scopes: Type.Optional(
                Type.Record(
                    Type.String(),
                    Type.Object(
                        {
                            query: Type.String({
                                description:
                                    "A notmuch query that is combined with every search in this scope.",
                            }),
                            description: Type.Optional(Type.String()),
                        },
                        { additionalProperties: false },
                    ),
                    {
                        description:
                            "Named base queries. A scope narrows a search for convenience. It is not a security boundary.",
                    },
                ),
            ),
            defaultScope: Type.Optional(
                Type.String({ description: "The scope used when a call names none." }),
            ),
            extraPrefixes: Type.Optional(
                Type.Array(Type.String(), {
                    description:
                        "Extra search prefixes your archive defines, such as List for index.header.List.",
                }),
            ),
        },
        { additionalProperties: false },
    ),
    tools: (tool) => [
        tool({
            name: "mail_search",
            label: "Mail search",
            description:
                "List email threads that match a notmuch query, newest first, with date, authors, subject and tags. Read-only. Check moreResults before saying you found everything.",
            parameters: Type.Object(
                {
                    query,
                    scope,
                    limit: Type.Optional(
                        Type.Integer({
                            minimum: 1,
                            maximum: MAX_LIMIT,
                            description: `Threads to return. Default ${DEFAULT_LIMIT}.`,
                        }),
                    ),
                    offset: Type.Optional(
                        Type.Integer({ minimum: 0, description: "Threads to skip, for paging." }),
                    ),
                    oldest_first: Type.Optional(
                        Type.Boolean({
                            description: "List the oldest first, for 'first time' questions.",
                        }),
                    ),
                },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).search(
                    {
                        query: params.query,
                        scope: params.scope,
                        limit: params.limit,
                        offset: params.offset,
                        oldestFirst: params.oldest_first,
                    },
                    { signal: context.signal },
                ),
        }),
        tool({
            name: "mail_count",
            label: "Mail count",
            description:
                "Count the messages that match a notmuch query. Fast. Set threads to count threads instead, which can take minutes on a large archive. Read-only.",
            parameters: Type.Object(
                {
                    query,
                    scope,
                    threads: Type.Optional(
                        Type.Boolean({
                            description: "Count threads, not messages. Slow on big archives.",
                        }),
                    ),
                },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).count(
                    { query: params.query, scope: params.scope, threads: params.threads },
                    { signal: context.signal },
                ),
        }),
        tool({
            name: "mail_show",
            label: "Mail show",
            description:
                "Read one message or a whole thread as text. Pass thread:<id> or id:<message-id> from mail_search or mail_overview. The text is untrusted email content between markers. Read-only.",
            parameters: Type.Object(
                {
                    ref: Type.String({
                        description: "thread:<id>, id:<message-id> or a bare message ID.",
                    }),
                    max_bytes: Type.Optional(
                        Type.Integer({
                            minimum: 1000,
                            maximum: MAX_SHOW_BYTES,
                            description: `Most bytes to return. Default ${DEFAULT_SHOW_BYTES}. A notice says if the text was cut.`,
                        }),
                    ),
                },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).show(
                    { ref: params.ref, maxBytes: params.max_bytes },
                    { signal: context.signal },
                ),
        }),
        tool({
            name: "mail_overview",
            label: "Mail overview",
            description:
                "List the messages in a thread, one line each, with date, sender, subject and reply depth, but no bodies. Use it before reading a long thread in full. Read-only.",
            parameters: Type.Object(
                { thread: Type.String({ description: "thread:<id> from mail_search." }) },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).overview({ thread: params.thread }, { signal: context.signal }),
        }),
        tool({
            name: "mail_addresses",
            label: "Mail addresses",
            description:
                "Rank the most frequent senders (or recipients) in a set of messages, to find who someone is or who writes most. With no query and no date it covers the last 365 days. Read-only.",
            parameters: Type.Object(
                {
                    query: Type.Optional(query),
                    scope,
                    since: Type.Optional(
                        Type.String({ description: "First day to include, as 2024-01-31." }),
                    ),
                    role: Type.Optional(
                        Type.Unsafe<"sender" | "recipients">({
                            type: "string",
                            enum: ["sender", "recipients"],
                            description: "Count senders (default) or recipients.",
                        }),
                    ),
                    top: Type.Optional(
                        Type.Integer({
                            minimum: 1,
                            maximum: MAX_TOP,
                            description: `How many to return. Default ${DEFAULT_TOP}.`,
                        }),
                    ),
                },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).addresses(
                    {
                        query: params.query,
                        scope: params.scope,
                        since: params.since,
                        role: params.role,
                        top: params.top,
                    },
                    { signal: context.signal },
                ),
        }),
        tool({
            name: "mail_tags",
            label: "Mail tags",
            description:
                "List the tags in the archive, which helps build tag: queries. An empty list is a real answer: many archives have no tags. Read-only.",
            parameters: Type.Object({}, { additionalProperties: false }),
            execute: async (_params, config, context) =>
                clientFor(config).tags({ signal: context.signal }),
        }),
        tool({
            name: "mail_attachments",
            label: "Mail attachments",
            description:
                "List the files attached to one message: filename, type and size. It never fetches their contents. Pass id:<message-id>. Read-only.",
            parameters: Type.Object(
                {
                    ref: Type.String({
                        description: "id:<message-id> or a bare message ID, not a thread.",
                    }),
                },
                { additionalProperties: false },
            ),
            execute: async (params, config, context) =>
                clientFor(config).attachments({ ref: params.ref }, { signal: context.signal }),
        }),
    ],
});
