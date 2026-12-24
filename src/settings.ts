import { NotmuchError } from "./errors.js";

/** A named base query that is combined with every search that names it. */
export type ScopeConfig = {
    query: string;
    description?: string;
};

/** The plugin config as OpenClaw hands it over. Every field is optional. */
export type PluginConfig = {
    sshHost?: string;
    notmuchConfig?: string;
    notmuchBinary?: string;
    timeoutSeconds?: number;
    excludeTags?: string[];
    scopes?: Record<string, ScopeConfig>;
    defaultScope?: string;
    extraPrefixes?: string[];
};

/** Checked settings with defaults filled in. */
export type Settings = {
    sshHost?: string;
    notmuchConfig?: string;
    notmuchBinary: string;
    timeoutSeconds: number;
    excludeTags: string[];
    scopes: Record<string, ScopeConfig>;
    defaultScope?: string;
    extraPrefixes: string[];
};

export const DEFAULT_TIMEOUT_SECONDS = 120;
const HOST_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._@:%[\]-]*$/;
const TAG_PATTERN = /^[A-Za-z0-9_.@+:-]+$/;
const SCOPE_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,40}$/;
const PREFIX_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

/** True if the text has an ASCII control character, including a newline or a null byte. */
export function hasControlCharacter(text: string): boolean {
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code < 32 || code === 127) {
            return true;
        }
    }
    return false;
}

function cleanText(value: unknown, name: string): string | undefined {
    if (value === undefined || value === null) {
        return undefined;
    }
    if (typeof value !== "string") {
        throw new NotmuchError(`The ${name} setting must be text.`);
    }
    const text = value.trim();
    if (!text) {
        return undefined;
    }
    if (hasControlCharacter(text)) {
        throw new NotmuchError(`The ${name} setting has control characters.`);
    }
    return text;
}

function cleanList(value: unknown, name: string, pattern: RegExp): string[] {
    if (value === undefined || value === null) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw new NotmuchError(`The ${name} setting must be a list.`);
    }
    return value.map((item) => {
        if (typeof item !== "string" || !pattern.test(item.trim())) {
            throw new NotmuchError(`The ${name} setting has an entry with unsupported characters.`);
        }
        return item.trim();
    });
}

/**
 * Check the plugin config and fill in defaults.
 *
 * @param config - The raw plugin config, or undefined when nothing is set.
 * @returns Checked settings.
 * @throws NotmuchError when a setting is malformed. The message names the setting, never its value.
 */
export function parseSettings(config: PluginConfig | undefined): Settings {
    const sshHost = cleanText(config?.sshHost, "sshHost");
    if (sshHost !== undefined && !HOST_PATTERN.test(sshHost)) {
        throw new NotmuchError("The sshHost setting must be a plain host name or SSH alias.");
    }
    const notmuchConfig = cleanText(config?.notmuchConfig, "notmuchConfig");
    const notmuchBinary = cleanText(config?.notmuchBinary, "notmuchBinary") ?? "notmuch";
    const timeoutSeconds = config?.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
    if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 900) {
        throw new NotmuchError("The timeoutSeconds setting must be a whole number from 1 to 900.");
    }
    const scopes: Record<string, ScopeConfig> = {};
    for (const [name, scope] of Object.entries(config?.scopes ?? {})) {
        if (name === "none" || !SCOPE_NAME_PATTERN.test(name)) {
            throw new NotmuchError(
                "A scope name may use letters, digits, dots, dashes and underscores, and the name none is reserved.",
            );
        }
        const query = cleanText(scope?.query, `scopes.${name}.query`);
        if (!query) {
            throw new NotmuchError(`The scope ${name} needs a query.`);
        }
        scopes[name] = {
            query,
            description: cleanText(scope.description, `scopes.${name}.description`),
        };
    }
    const defaultScope = cleanText(config?.defaultScope, "defaultScope");
    if (defaultScope !== undefined && !(defaultScope in scopes)) {
        throw new NotmuchError("The defaultScope setting names a scope that is not defined.");
    }
    return {
        sshHost,
        notmuchConfig,
        notmuchBinary,
        timeoutSeconds,
        excludeTags: cleanList(config?.excludeTags, "excludeTags", TAG_PATTERN),
        scopes,
        defaultScope,
        extraPrefixes: cleanList(config?.extraPrefixes, "extraPrefixes", PREFIX_PATTERN),
    };
}
