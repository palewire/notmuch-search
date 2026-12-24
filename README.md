# notmuch-search

An [OpenClaw](https://openclaw.ai) plugin that lets an agent search a [notmuch](https://notmuchmail.org) email archive, on the same machine or on another one over SSH. It only reads. It cannot send, reply, tag, move or delete mail, and that is not going to change.

It bundles a short skill that teaches an agent how to build queries, read empty versus failed results and treat email as untrusted data.

## Tools

| Tool | What it does |
|---|---|
| `mail_search` | List matching threads with date, authors, subject and tags. Pages, and says honestly when more exist. |
| `mail_count` | Count matching messages, or threads. |
| `mail_show` | Read a message or a thread as text, wrapped in untrusted-content markers. |
| `mail_overview` | One line per message in a thread, with reply depth, and no bodies. |
| `mail_addresses` | Rank the most frequent senders or recipients. |
| `mail_tags` | List the archive's tags. |
| `mail_attachments` | List a message's attachments. It never fetches their contents. |

## Install

```sh
openclaw plugins install clawhub:@palewire/notmuch-search
```

Then add settings under `plugins.entries.notmuch-search.config`.

## Settings

| Setting | Meaning |
|---|---|
| `sshHost` | SSH alias of the machine that runs notmuch. Leave it out to use notmuch on the same machine. The key must work without a password prompt. |
| `notmuchConfig` | Path of the notmuch config file, on the machine that runs notmuch. |
| `notmuchBinary` | The notmuch program. Default `notmuch`. |
| `timeoutSeconds` | Seconds to wait for one command, 1 to 900. Default 120. Over SSH, notmuch is also stopped on the remote side just before. |
| `excludeTags` | Messages with these tags, such as `spam`, are left out of every result, including lookups by reference. |
| `scopes` | Named base queries, each with a `query` and an optional `description`. A scope narrows a search for convenience. It is not a security boundary. |
| `defaultScope` | The scope used when a call names none. A call can pass `none` to skip it. |
| `extraPrefixes` | Search prefixes your own archive defines, such as `List`. |

Example:

```json
{
  "sshHost": "mail-archive",
  "notmuchConfig": "/home/me/.notmuch-config",
  "excludeTags": ["spam"],
  "scopes": { "personal": { "query": "not tag:list", "description": "No mailing lists" } },
  "defaultScope": "personal"
}
```

## How it keeps you safe

- **Read-only by construction.** The plugin only runs `notmuch search`, `count`, `show` and `address`. Nothing else is reachable from a tool.
- **No shell on your machine.** Arguments go straight to the program. Over SSH the remote shell does read the command line, so every piece is single-quoted first, and options end before the host name.
- **Email is data.** Message text comes back between markers that carry a fresh random id each time, with a reminder that nothing inside is an instruction.
- **Silent misses become errors.** notmuch treats a misspelled prefix such as `From:` or `status:unread` as an ordinary word that no message contains, so a typo looks like an empty mailbox. The plugin rejects those queries and says how to fix them. It also rejects unbalanced parentheses, so a query cannot escape its scope.
- **Failures are errors.** An unreachable archive, a time-out or a bad answer is never returned as "no results". If output is cut, it says so.
- **Errors stay tidy.** They never include message text, and the SSH host name is replaced.

**Read-only is only as strong as the account.** If the SSH login can also write to the mail folder, this plugin still does not, but the login could. A restricted key, such as a forced command on the archive machine, is the stronger fix.

## What it does not do

- No sending, replying, forwarding, drafting, tagging, moving, deleting, exporting or syncing.
- No search by meaning, and no reading attachment contents.
- No "who owes me a reply" style tools. Ask the agent to combine search and addresses instead.

## Develop

```sh
npm ci --ignore-scripts
npm run check
```

Tests use fake `notmuch` and `ssh` output only. They never touch a real archive. See [AGENTS.md](AGENTS.md) and [RELEASING.md](RELEASING.md).

Unofficial: this project is not affiliated with notmuch. The listing icon is notmuch's own logo from notmuchmail.org, padded to a square and otherwise unchanged. It belongs to its owners.

Built from [palewire/openclaw-plugin-template](https://github.com/palewire/openclaw-plugin-template).

## License

MIT. See [LICENSE](LICENSE).
