# Changelog

All notable changes are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0]

First release.

### Added

- Seven read-only tools for a notmuch email archive: `mail_search`, `mail_count`, `mail_show`, `mail_overview`, `mail_addresses`, `mail_tags` and `mail_attachments`.
- Local mode, or SSH mode through an `sshHost` setting.
- Optional scopes, excluded tags and extra search prefixes.
- Query checks that turn silent misses, such as a capitalized prefix or an unknown tag, into errors that say how to fix the query.
- Untrusted-content markers around message text, honest "more results" flags and a stop on output that grows too large.
- A bundled skill with query, reading and safety guidance.
