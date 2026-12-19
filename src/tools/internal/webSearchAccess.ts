/**
 * @fileoverview Production-grade multi-provider web search engine for Hernex.
 * Supports keyed providers (SearXNG, Brave, Serper, Tavily, Exa, Firecrawl, Parallel, TinyFish),
 * a shuffled keyless MCP/API fallback pool, and a balanced DuckDuckGo HTML/Lite engine as the
 * lowest fallback. Enforces always-on SafeSearch, bounded streaming reads, per-provider
 * cooldowns, secret redaction, and a byte- and entry-bounded LRU response cache.
 * @packageDocumentation
 */

import TurndownService from "turndown";
import type { FetchFunction } from "../WebFetchTool.js";

/**
 * Supported web search provider identifiers.
 */
export type WebSearchProviderId =
  | "searxng"
  | "brave"
  | "serper"
  | "tavily"
  | "exa"
  | "firecrawl"
  | "parallel"
  | "tinyfish"
  | "duckduckgo";

/**
 * Supported time range filters for search results.
 */
export type SearchTimeFilter = "all" | "day" | "week" | "month" | "year";

/**
 * Normalized organic search result item returned across all providers.
 */
export interface WebSearchResultItem {
  /**
   * Result title in clean text.
   */
  readonly title: string;

  /**
   * Clean, canonical target URL.
   */
  readonly url: string;

  /**
   * Hostname of the destination website without a leading `www.`.
   */
  readonly domain: string;

  /**
   * Result snippet formatted in clean text or Markdown.
   */
  readonly snippet: string;

  /**
   * Optional ISO-8601 publication timestamp when provided by the search backend.
   */
  readonly publishedAt?: string;
}

/**
 * Instant answer metadata from the DuckDuckGo Instant Answer API.
 */
export interface WebSearchInstantAnswer {
  /**
   * Entity or topic heading.
   */
  readonly heading?: string;

  /**
   * Wikipedia or source abstract summary.
   */
  readonly abstract?: string;

  /**
   * Name of the abstract provider (e.g. "Wikipedia").
   */
  readonly source?: string;

  /**
   * Direct URL to the full source article.
   */
  readonly sourceUrl?: string;

  /**
   * Related entity topic links.
   */
  readonly relatedTopics?: readonly {
    readonly text: string;
    readonly url: string;
  }[];
}

/**
 * Uniform input contract shared across all search providers.
 */
export interface WebSearchQueryInput {
  /**
   * Search query text.
   */
  readonly query: string;

  /**
   * Maximum number of results to return (1-25, default: 10).
   */
  readonly limit?: number | undefined;

  /**
   * Pagination offset index (0-based, default: 0).
   */
  readonly offset?: number | undefined;

  /**
   * Time range filter for results.
   */
  readonly time?: SearchTimeFilter | undefined;

  /**
   * Optional whitelist of domain names to restrict results to.
   */
  readonly allowedDomains?: readonly string[] | undefined;

  /**
   * Optional blacklist of domain names to exclude from results.
   */
  readonly blockedDomains?: readonly string[] | undefined;
}

/**
 * Structured result returned by {@link WebSearchAccess.search}.
 */
export interface WebSearchQueryOutput {
  /**
   * Trimmed query string that was executed.
   */
  readonly query: string;

  /**
   * Provider that fulfilled the search request.
   */
  readonly provider: WebSearchProviderId;

  /**
   * Normalized organic search result items for the requested page.
   */
  readonly results: readonly WebSearchResultItem[];

  /**
   * Number of results returned in this batch.
   */
  readonly totalResults: number;

  /**
   * Current 0-based pagination offset.
   */
  readonly offset: number;

  /**
   * Next pagination offset index if another page is available.
   */
  readonly nextOffset?: number;

  /**
   * Whether additional result pages are available.
   */
  readonly hasNextPage: boolean;

  /**
   * Whether this result was served from the in-memory LRU cache.
   */
  readonly cached: boolean;

  /**
   * Execution duration in milliseconds.
   */
  readonly durationMs: number;

  /**
   * Optional instant answer summary when returned by the DuckDuckGo fallback.
   */
  readonly instantAnswer?: WebSearchInstantAnswer;
}

/**
 * Fetch implementation signature accepted by {@link WebSearchAccess}.
 */
export type WebSearchFetch = FetchFunction | typeof fetch;

/**
 * Configuration options for initializing a {@link WebSearchAccess} instance.
 */
export interface WebSearchAccessOptions {
  /**
   * Optional custom fetch implementation for testing or sandboxing.
   */
  readonly fetchFn?: WebSearchFetch | undefined;

  /**
   * Optional environment map supplying provider credentials and pinning.
   * Defaults to `process.env`.
   */
  readonly env?: Record<string, string | undefined> | undefined;

  /**
   * Cache entry time-to-live in milliseconds. Defaults to 15 minutes.
   */
  readonly cacheTtlMs?: number | undefined;

  /**
   * Maximum number of entries retained in the LRU cache. Defaults to 256.
   */
  readonly cacheMaxEntries?: number | undefined;

  /**
   * Maximum aggregate UTF-8 byte budget for the LRU cache. Defaults to 8 MB.
   */
  readonly cacheMaxBytes?: number | undefined;

  /**
   * Per-search request timeout in milliseconds. Defaults to 25 seconds.
   */
  readonly requestTimeoutMs?: number | undefined;

  /**
   * Maximum allowed response body size in bytes. Defaults to 512 KB.
   */
  readonly maxResponseBytes?: number | undefined;

  /**
   * Maximum allowed UTF-8 byte size for each result title. Defaults to 512 B.
   */
  readonly maxTitleBytes?: number | undefined;

  /**
   * Maximum allowed UTF-8 byte size for each result URL. Defaults to 2 KB.
   * Results with URLs exceeding this limit are omitted rather than truncated.
   */
  readonly maxUrlBytes?: number | undefined;

  /**
   * Maximum allowed UTF-8 byte size for each result domain. Defaults to 256 B.
   */
  readonly maxDomainBytes?: number | undefined;

  /**
   * Maximum allowed UTF-8 byte size for each result snippet. Defaults to 32 KB.
   */
  readonly maxSnippetBytes?: number | undefined;

  /**
   * Maximum allowed UTF-8 byte size for an instant answer abstract. Defaults to 16 KB.
   */
  readonly maxInstantAnswerBytes?: number | undefined;

  /**
   * Maximum aggregate UTF-8 byte budget for all result items in a single response.
   * Defaults to 128 KB.
   */
  readonly maxTotalOutputBytes?: number | undefined;

  /**
   * Whether to apply human-like timing jitter (100-300 ms) before DuckDuckGo fallback requests.
   * Defaults to true.
   */
  readonly enableJitter?: boolean | undefined;

  /**
   * Optional clock override for deterministic tests.
   */
  readonly nowFn?: (() => number) | undefined;

  /**
   * Optional RNG override for deterministic tests.
   */
  readonly randomFn?: (() => number) | undefined;

  /**
   * Optional diagnostic callback invoked when providers fail over or config is ignored.
   */
  readonly onWarning?: ((message: string) => void) | undefined;
}

const defaultCacheTtlMs = 15 * 60 * 1000;
const defaultCacheMaxEntries = 256;
const defaultCacheMaxBytes = 8 * 1024 * 1024;
const defaultRequestTimeoutMs = 25_000;
const defaultMaxResponseBytes = 512 * 1024;
const defaultMaxTitleBytes = 512;
const defaultMaxUrlBytes = 2 * 1024;
const defaultMaxDomainBytes = 256;
const defaultMaxSnippetBytes = 32 * 1024;
const defaultMaxInstantAnswerBytes = 16 * 1024;
const defaultMaxTotalOutputBytes = 128 * 1024;
const defaultMaxRelatedTopics = 10;
const defaultMaxRelatedTopicTextBytes = 512;
const defaultLimit = 10;
const maxLimit = 25;
const quotaCooldownMs = 15 * 60 * 1000;
const duckDuckGoAnomalyCooldownMs = 5 * 60 * 1000;
const transientCooldownMs = 60 * 1000;

const configuredProviderOrder: readonly WebSearchProviderId[] = [
  "searxng",
  "brave",
  "serper",
  "tavily",
  "exa",
  "firecrawl",
  "parallel",
  "tinyfish",
];

const keylessProviderIds: readonly WebSearchProviderId[] = [
  "exa",
  "tavily",
  "firecrawl",
  "parallel",
  "tinyfish",
];

const validProviderIds = new Set<WebSearchProviderId>([
  ...configuredProviderOrder,
  "duckduckgo",
]);

const realisticUserAgents: readonly string[] = [
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
];

const turndownInstance = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
  emDelimiter: "_",
  strongDelimiter: "**",
});

turndownInstance.remove([
  "script",
  "style",
  "noscript",
  "svg",
  "iframe",
  "form",
]);

/**
 * Internal error carrying HTTP status, cooldown hints, and fail-fast auth semantics.
 */
class WebSearchProviderError extends Error {
  public readonly status?: number;
  public readonly cooldownMs?: number;
  public readonly isAuthError: boolean;

  public constructor(
    message: string,
    options: {
      readonly status?: number;
      readonly cooldownMs?: number;
      readonly isAuthError?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "WebSearchProviderError";
    if (options.status !== undefined) {
      this.status = options.status;
    }
    if (options.cooldownMs !== undefined) {
      this.cooldownMs = options.cooldownMs;
    }
    this.isAuthError = options.isAuthError ?? false;
  }
}

interface NormalizedProviderContext {
  readonly query: string;
  readonly limit: number;
  readonly offset: number;
  readonly time?: Exclude<SearchTimeFilter, "all">;
  readonly allowedDomains: readonly string[];
  readonly blockedDomains: readonly string[];
  readonly signal: AbortSignal;
}

interface ProviderExecutionResult {
  readonly items: readonly WebSearchResultItem[];
  readonly nextOffset?: number;
  readonly instantAnswer?: WebSearchInstantAnswer;
}

interface CachedSearchEntry {
  readonly timestamp: number;
  readonly sizeBytes: number;
  readonly output: Omit<WebSearchQueryOutput, "cached" | "durationMs">;
}

/**
 * Masks known secret values and common token formats inside diagnostic messages.
 *
 * @param message - Raw text that may contain secrets.
 * @param knownSecrets - Explicit secret strings to redact verbatim.
 * @returns Redacted string safe for error surfaces and warning hooks.
 */
function redactSecrets(
  message: string,
  knownSecrets: readonly string[] = [],
): string {
  let redacted = message;
  for (const secret of knownSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 4) {
      redacted = redacted.split(trimmed).join("[REDACTED]");
    }
  }
  return redacted
    .replace(/\bBearer\s+[A-Za-z0-9._\-~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk|tvly|fc|exa|pf)-[A-Za-z0-9_\-]{8,}\b/gi, "[REDACTED]");
}

/**
 * Converts HTML snippet markup into clean, readable Markdown text.
 *
 * @param html - Raw HTML snippet string.
 * @returns Clean Markdown string with entities decoded and excessive whitespace collapsed.
 */
export function convertSnippetToMarkdown(html: string): string {
  if (!html || html.trim().length === 0) {
    return "";
  }
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");

  const markdown = turndownInstance.turndown(cleaned);
  return markdown.replace(/\s+/g, " ").trim();
}

/**
 * Unwraps DuckDuckGo redirect tracking URLs into clean, canonical target URLs.
 *
 * @param rawUrl - Raw URL string from DuckDuckGo search results.
 * @returns Unwrapped canonical target URL.
 */
export function unwrapDuckDuckGoUrl(rawUrl: string): string {
  if (!rawUrl) {
    return "";
  }

  const unescaped = rawUrl.replace(/&amp;/g, "&").trim();
  if (
    !unescaped.includes("duckduckgo.com/l/") &&
    !unescaped.includes("/l/?uddg=")
  ) {
    if (unescaped.startsWith("//")) {
      return `https:${unescaped}`;
    }
    return unescaped;
  }

  try {
    const fullUrl = unescaped.startsWith("//")
      ? `https:${unescaped}`
      : unescaped.startsWith("/")
        ? `https://duckduckgo.com${unescaped}`
        : unescaped;

    const parsed = new URL(fullUrl);
    const uddgParam = parsed.searchParams.get("uddg");
    if (uddgParam) {
      return decodeURIComponent(uddgParam);
    }
    return fullUrl;
  } catch {
    return unescaped;
  }
}

/**
 * Extracts the normalized hostname domain from a URL safely.
 *
 * @param targetUrl - Valid URL string.
 * @returns Hostname without leading `www.`, or empty string if parsing fails.
 */
export function extractDomainFromUrl(targetUrl: string): string {
  try {
    return new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function normalizeDomainEntry(raw: string): string | null {
  const trimmed = raw.trim().replace(/^-/, "").toLowerCase();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = trimmed.includes("://")
      ? new URL(trimmed)
      : new URL(`https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./, "").replace(/\.+$/, "");
    return host || null;
  } catch {
    return null;
  }
}

function normalizeDomainList(domains?: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of domains ?? []) {
    const domain = normalizeDomainEntry(raw);
    if (domain && !out.includes(domain)) {
      out.push(domain);
    }
  }
  return out;
}

function hostMatchesDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function matchesDomainFilters(
  url: string,
  allowedDomains: readonly string[],
  blockedDomains: readonly string[],
): boolean {
  if (allowedDomains.length === 0 && blockedDomains.length === 0) {
    return true;
  }
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (
    allowedDomains.length > 0 &&
    !allowedDomains.some((domain) => hostMatchesDomain(hostname, domain))
  ) {
    return false;
  }
  return !blockedDomains.some((domain) => hostMatchesDomain(hostname, domain));
}

function buildQueryWithDomains(
  query: string,
  allowedDomains: readonly string[],
  blockedDomains: readonly string[],
): string {
  const parts = [query];
  if (allowedDomains.length === 1) {
    parts.push(`site:${allowedDomains[0]}`);
  } else if (allowedDomains.length > 1) {
    parts.push(
      `(${allowedDomains.map((domain) => `site:${domain}`).join(" OR ")})`,
    );
  }
  for (const domain of blockedDomains) {
    parts.push(`-site:${domain}`);
  }
  return parts.join(" ");
}

function normalizeHttpUrl(raw: string | undefined): string | null {
  if (!raw?.trim()) {
    return null;
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Truncates a string to fit within a maximum UTF-8 byte budget without splitting
 * multi-byte characters. Prefers breaking on a nearby whitespace boundary.
 *
 * @param text - Input text to bound.
 * @param maxBytes - Maximum allowed UTF-8 byte length.
 * @returns Original text when within budget, or a cleanly truncated string.
 */
function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  if (!text || maxBytes <= 0) {
    return "";
  }
  const encoded = Buffer.from(text, "utf8");
  if (encoded.byteLength <= maxBytes) {
    return text;
  }

  const suffix = " ...";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, "utf8"));
  if (budget === 0) {
    return encoded.subarray(0, maxBytes).toString("utf8");
  }

  // Step back over any UTF-8 continuation bytes (0b10xxxxxx) to avoid splitting a code point.
  let end = budget;
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) {
    end--;
  }

  let sliced = encoded.subarray(0, end).toString("utf8");
  const lastBreak = Math.max(sliced.lastIndexOf("\n"), sliced.lastIndexOf(" "));
  if (lastBreak > sliced.length * 0.7) {
    sliced = sliced.slice(0, lastBreak);
  }
  return `${sliced.trimEnd()}${suffix}`;
}

function stripHtmlTags(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function parseRetryAfterMs(headerValue: string | null, nowMs: number): number {
  if (!headerValue?.trim()) {
    return transientCooldownMs;
  }
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds)) {
    return seconds >= 0 ? seconds * 1000 : transientCooldownMs;
  }
  const dateMs = Date.parse(headerValue);
  return Number.isFinite(dateMs)
    ? Math.max(0, dateMs - nowMs)
    : transientCooldownMs;
}

function cooldownForStatus(
  status: number,
  retryAfterHeader: string | null,
  nowMs: number,
): number {
  if (status === 429) {
    return parseRetryAfterMs(retryAfterHeader, nowMs);
  }
  if (status === 402 || status === 432) {
    return quotaCooldownMs;
  }
  return transientCooldownMs;
}

function toIsoDateIfValid(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim() || raw.trim() === "N/A") {
    return undefined;
  }
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function timeFilterStartIso(
  time: Exclude<SearchTimeFilter, "all">,
  nowMs: number,
): string {
  const daysByFilter: Record<Exclude<SearchTimeFilter, "all">, number> = {
    day: 1,
    week: 7,
    month: 30,
    year: 365,
  };
  return new Date(nowMs - daysByFilter[time] * 86_400_000).toISOString();
}

function mapDuckDuckGoTimeFilter(
  time?: Exclude<SearchTimeFilter, "all">,
): string {
  switch (time) {
    case "day":
      return "d";
    case "week":
      return "w";
    case "month":
      return "m";
    case "year":
      return "y";
    default:
      return "";
  }
}

function getRandomUserAgent(randomFn: () => number): string {
  const index = Math.floor(randomFn() * realisticUserAgents.length);
  return realisticUserAgents[index] ?? realisticUserAgents[0]!;
}

function buildRealisticBrowserHeaders(
  randomFn: () => number,
): Record<string, string> {
  return {
    "User-Agent": getRandomUserAgent(randomFn),
    Accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "Upgrade-Insecure-Requests": "1",
    "Cache-Control": "max-age=0",
  };
}

async function applyHumanJitter(
  randomFn: () => number,
  abortSignal: AbortSignal,
): Promise<void> {
  const delayMs = Math.floor(100 + randomFn() * 200);
  await new Promise<void>((resolve, reject) => {
    if (abortSignal.aborted) {
      reject(abortSignal.reason ?? new Error("Web search aborted."));
      return;
    }
    const timer = setTimeout(() => {
      resolve();
    }, delayMs);

    abortSignal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(abortSignal.reason ?? new Error("Web search aborted."));
      },
      { once: true },
    );
  });
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new WebSearchProviderError(
        `Search response exceeded ${maxBytes} bytes`,
        { cooldownMs: transientCooldownMs },
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new WebSearchProviderError(
          `Search response exceeded ${maxBytes} bytes`,
          { cooldownMs: transientCooldownMs },
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function extractMcpJsonRpcResult(
  body: string,
): { readonly result: unknown } | { readonly error: string } | undefined {
  const parsePayload = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed.startsWith("{")) {
      return undefined;
    }
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") {
        return undefined;
      }
      if (!("id" in parsed) || "method" in parsed) {
        return undefined;
      }
      if (parsed.error && typeof parsed.error === "object") {
        const errObj = parsed.error as Record<string, unknown>;
        return {
          error:
            typeof errObj.message === "string"
              ? errObj.message
              : "MCP search request failed",
        };
      }
      if (!("result" in parsed)) {
        return undefined;
      }
      return { result: parsed.result };
    } catch {
      return undefined;
    }
  };

  const direct = parsePayload(body);
  if (direct) {
    return direct;
  }

  for (const line of body.split("\n")) {
    if (!line.startsWith("data: ")) {
      continue;
    }
    const extracted = parsePayload(line.slice(6));
    if (extracted) {
      return extracted;
    }
  }
  return undefined;
}

function extractFirstTextContent(
  result: Record<string, unknown>,
): string | undefined {
  if (!Array.isArray(result.content)) {
    return undefined;
  }
  for (const item of result.content) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as Record<string, unknown>).text === "string"
    ) {
      return (item as Record<string, unknown>).text as string;
    }
  }
  return undefined;
}

function parseExaTextResults(text: string): WebSearchResultItem[] {
  return text.split(/\n\n---\n\n/).flatMap((block) => {
    const url = block.match(/^URL:\s*(.+)$/m)?.[1]?.trim();
    if (!url) {
      return [];
    }
    const title = block.match(/^Title:\s*(.+)$/m)?.[1]?.trim();
    const publishedText = block.match(/^Published:\s*(.+)$/m)?.[1]?.trim();
    const publishedAt = toIsoDateIfValid(publishedText);
    const snippet =
      block.match(/^(?:Highlights|Text):\s*\n?([\s\S]*)$/m)?.[1]?.trim() ?? "";

    return [
      {
        title: title && title !== "N/A" ? title : url,
        url,
        domain: extractDomainFromUrl(url),
        snippet,
        ...(publishedAt !== undefined ? { publishedAt } : {}),
      },
    ];
  });
}

function parseDuckDuckGoHtmlResults(html: string): {
  readonly items: WebSearchResultItem[];
  readonly nextOffset?: number;
} {
  const items: WebSearchResultItem[] = [];
  const resultRegex =
    /<div class="result results_links results_links_deep web-result[\s\S]*?<h2 class="result__title">[\s\S]*?<a rel="nofollow" class="result__a" href="([^"]+)">([\s\S]*?)<\/a>[\s\S]*?<a class="result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g;

  for (const match of html.matchAll(resultRegex)) {
    const rawUrl = match[1] ?? "";
    const rawTitle = match[2] ?? "";
    const rawSnippet = match[3] ?? "";

    if (rawUrl.includes("duckduckgo.com/y.js")) {
      continue;
    }
    const unwrappedUrl = unwrapDuckDuckGoUrl(rawUrl);
    if (!unwrappedUrl || unwrappedUrl.startsWith("/")) {
      continue;
    }
    items.push({
      title: convertSnippetToMarkdown(rawTitle),
      url: unwrappedUrl,
      domain: extractDomainFromUrl(unwrappedUrl),
      snippet: convertSnippetToMarkdown(rawSnippet),
    });
  }

  let nextOffset: number | undefined;
  for (const formMatch of html.matchAll(/<form[\s\S]*?<\/form>/g)) {
    const sMatch = formMatch[0].match(/name="s" value="(\d+)"/);
    if (sMatch?.[1]) {
      nextOffset = parseInt(sMatch[1], 10);
      break;
    }
  }

  return nextOffset !== undefined ? { items, nextOffset } : { items };
}

function parseDuckDuckGoLiteResults(html: string): {
  readonly items: WebSearchResultItem[];
  readonly nextOffset?: number;
} {
  const items: WebSearchResultItem[] = [];
  const rows = [...html.matchAll(/<tr>[\s\S]*?<\/tr>/g)];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]?.[0] ?? "";
    if (row.includes("result-sponsored")) {
      continue;
    }
    const linkMatch = row.match(
      /<a rel="nofollow" href="([^"]+)" class='result-link'>([\s\S]*?)<\/a>/,
    );
    if (!linkMatch) {
      continue;
    }

    const rawUrl = linkMatch[1] ?? "";
    const rawTitle = linkMatch[2] ?? "";
    if (rawUrl.includes("duckduckgo.com/y.js")) {
      continue;
    }

    const unwrappedUrl = unwrapDuckDuckGoUrl(rawUrl);
    if (!unwrappedUrl || unwrappedUrl.startsWith("/")) {
      continue;
    }

    let snippet = "";
    const nextRow = rows[i + 1]?.[0];
    if (nextRow) {
      const snippetMatch = nextRow.match(
        /<td class='result-snippet'>([\s\S]*?)<\/td>/,
      );
      if (snippetMatch?.[1]) {
        snippet = convertSnippetToMarkdown(snippetMatch[1]);
      }
    }

    items.push({
      title: convertSnippetToMarkdown(rawTitle),
      url: unwrappedUrl,
      domain: extractDomainFromUrl(unwrappedUrl),
      snippet,
    });
  }

  let nextOffset: number | undefined;
  for (const formMatch of html.matchAll(/<form[\s\S]*?<\/form>/g)) {
    const sMatch = formMatch[0].match(/name="s" value="(\d+)"/);
    if (sMatch?.[1]) {
      nextOffset = parseInt(sMatch[1], 10);
      break;
    }
  }

  return nextOffset !== undefined ? { items, nextOffset } : { items };
}

function isDuckDuckGoAnomalyHtml(html: string): boolean {
  return (
    html.includes("anomaly-modal") ||
    html.includes("anomalyDetectionBlock") ||
    html.includes("Please complete the following challenge")
  );
}

/**
 * Multi-provider web search router with automatic failover, cooldown tracking,
 * always-on SafeSearch, bounded response reads, LRU caching, and a balanced
 * DuckDuckGo HTML/Lite fallback engine.
 */
export class WebSearchAccess {
  private readonly fetchFn: WebSearchFetch;
  private readonly env: Record<string, string | undefined>;
  private readonly cacheTtlMs: number;
  private readonly cacheMaxEntries: number;
  private readonly cacheMaxBytes: number;
  private readonly requestTimeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly maxTitleBytes: number;
  private readonly maxUrlBytes: number;
  private readonly maxDomainBytes: number;
  private readonly maxSnippetBytes: number;
  private readonly maxInstantAnswerBytes: number;
  private readonly maxTotalOutputBytes: number;
  private readonly enableJitter: boolean;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private readonly onWarning?: (message: string) => void;
  private readonly cooldowns = new Map<WebSearchProviderId, number>();
  private readonly cache = new Map<string, CachedSearchEntry>();
  private cacheBytes = 0;

  /**
   * Creates a new {@link WebSearchAccess} instance.
   *
   * @param options - Optional runtime, caching, timeout, and testability overrides.
   */
  public constructor(options: WebSearchAccessOptions = {}) {
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
    this.env = options.env ?? process.env;
    this.cacheTtlMs = options.cacheTtlMs ?? defaultCacheTtlMs;
    this.cacheMaxEntries = options.cacheMaxEntries ?? defaultCacheMaxEntries;
    this.cacheMaxBytes = options.cacheMaxBytes ?? defaultCacheMaxBytes;
    this.requestTimeoutMs = options.requestTimeoutMs ?? defaultRequestTimeoutMs;
    this.maxResponseBytes = options.maxResponseBytes ?? defaultMaxResponseBytes;
    this.maxTitleBytes = options.maxTitleBytes ?? defaultMaxTitleBytes;
    this.maxUrlBytes = options.maxUrlBytes ?? defaultMaxUrlBytes;
    this.maxDomainBytes = options.maxDomainBytes ?? defaultMaxDomainBytes;
    this.maxSnippetBytes = options.maxSnippetBytes ?? defaultMaxSnippetBytes;
    this.maxInstantAnswerBytes =
      options.maxInstantAnswerBytes ?? defaultMaxInstantAnswerBytes;
    this.maxTotalOutputBytes =
      options.maxTotalOutputBytes ?? defaultMaxTotalOutputBytes;
    this.enableJitter = options.enableJitter ?? true;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.randomFn = options.randomFn ?? (() => Math.random());
    if (options.onWarning) {
      this.onWarning = options.onWarning;
    }
  }

  /**
   * Returns current cache entry count and approximate UTF-8 byte usage.
   *
   * @returns Cache occupancy statistics.
   */
  public getCacheStats(): { readonly entries: number; readonly bytes: number } {
    return {
      entries: this.cache.size,
      bytes: this.cacheBytes,
    };
  }

  /**
   * Executes a web search across configured providers, falling back through the
   * shuffled keyless pool and finally to the balanced DuckDuckGo engine.
   *
   * @param input - Normalized search query parameters.
   * @param abortSignal - Optional cancellation signal from the tool execution context.
   * @returns Structured search results including provider attribution and cache metadata.
   */
  public async search(
    input: WebSearchQueryInput,
    abortSignal?: AbortSignal,
  ): Promise<WebSearchQueryOutput> {
    const startMs = this.nowFn();
    const query = input.query.trim();
    if (!query) {
      throw new Error("Search query cannot be empty.");
    }

    const limit = Math.max(
      1,
      Math.min(maxLimit, Math.floor(input.limit ?? defaultLimit)),
    );
    const offset = Math.max(0, Math.floor(input.offset ?? 0));
    const time = input.time && input.time !== "all" ? input.time : undefined;
    const allowedDomains = normalizeDomainList(input.allowedDomains);
    const blockedDomains = normalizeDomainList(input.blockedDomains);

    const timeoutSignal = AbortSignal.timeout(this.requestTimeoutMs);
    const signal = abortSignal
      ? AbortSignal.any([timeoutSignal, abortSignal])
      : timeoutSignal;

    const ctx: NormalizedProviderContext = {
      query,
      limit,
      offset,
      ...(time !== undefined ? { time } : {}),
      allowedDomains,
      blockedDomains,
      signal,
    };

    const cacheKey = this.getCacheKey(ctx);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      if (startMs - cached.timestamp < this.cacheTtlMs) {
        // Refresh LRU recency without resetting the entry's TTL timestamp.
        this.cache.delete(cacheKey);
        this.cache.set(cacheKey, cached);
        return {
          ...cached.output,
          cached: true,
          durationMs: Math.max(0, this.nowFn() - startMs),
        };
      }
      this.deleteCacheEntry(cacheKey);
    }

    const candidates = this.buildCandidateOrder(startMs);
    let lastError: Error | undefined;

    for (const provider of candidates) {
      if (abortSignal?.aborted) {
        throw new Error("Web search aborted.");
      }
      try {
        const result = await this.executeProvider(provider, ctx);
        const filtered = result.items.filter((item) =>
          matchesDomainFilters(
            item.url,
            ctx.allowedDomains,
            ctx.blockedDomains,
          ),
        );

        if (provider === "duckduckgo" && result.items.length === 0) {
          throw new WebSearchProviderError(
            "duckduckgo returned no organic results",
            { cooldownMs: transientCooldownMs },
          );
        }

        const providerHandlesOffset =
          provider === "searxng" ||
          provider === "brave" ||
          provider === "serper" ||
          provider === "duckduckgo";

        const rawPageItems = providerHandlesOffset
          ? filtered.slice(0, ctx.limit)
          : filtered.slice(ctx.offset, ctx.offset + ctx.limit);

        const pageItems = this.applyElementLimits(rawPageItems);
        const boundedInstantAnswer = result.instantAnswer
          ? this.boundInstantAnswer(result.instantAnswer)
          : undefined;

        const nextOffset =
          provider === "duckduckgo"
            ? result.nextOffset
            : (providerHandlesOffset
                  ? filtered.length > ctx.limit ||
                    pageItems.length === ctx.limit
                  : filtered.length > ctx.offset + ctx.limit) &&
                pageItems.length > 0
              ? ctx.offset + pageItems.length
              : undefined;

        const hasNextPage = nextOffset !== undefined;

        const outputBase: Omit<WebSearchQueryOutput, "cached" | "durationMs"> =
          {
            query: ctx.query,
            provider,
            results: pageItems,
            totalResults: pageItems.length,
            offset: ctx.offset,
            ...(nextOffset !== undefined ? { nextOffset } : {}),
            hasNextPage,
            ...(boundedInstantAnswer !== undefined
              ? { instantAnswer: boundedInstantAnswer }
              : {}),
          };

        this.setCacheEntry(cacheKey, outputBase, this.nowFn());

        return {
          ...outputBase,
          cached: false,
          durationMs: Math.max(0, this.nowFn() - startMs),
        };
      } catch (err) {
        const errorObj =
          err instanceof Error ? err : new Error(String(err ?? "Unknown"));
        lastError = errorObj;

        if (
          errorObj instanceof WebSearchProviderError &&
          errorObj.isAuthError
        ) {
          throw errorObj;
        }

        const nowMs = this.nowFn();
        const cooldownMs =
          errorObj instanceof WebSearchProviderError && errorObj.cooldownMs
            ? errorObj.cooldownMs
            : transientCooldownMs;
        this.cooldowns.set(provider, nowMs + cooldownMs);

        this.warn(
          `WebSearch provider "${provider}" failed (${redactSecrets(errorObj.message, this.getKnownSecrets())}); failing over`,
        );
      }
    }

    throw (
      lastError ??
      new Error(
        "All configured web search providers failed or are unavailable.",
      )
    );
  }

  private applyElementLimits(
    items: readonly WebSearchResultItem[],
  ): WebSearchResultItem[] {
    const bounded: WebSearchResultItem[] = [];
    let usedBytes = 0;

    for (const item of items) {
      const urlBytes = Buffer.byteLength(item.url, "utf8");
      if (urlBytes > this.maxUrlBytes) {
        continue;
      }

      const title = truncateToUtf8Bytes(item.title, this.maxTitleBytes);
      const domain = truncateToUtf8Bytes(item.domain, this.maxDomainBytes);
      const baseBytes =
        Buffer.byteLength(title, "utf8") +
        urlBytes +
        Buffer.byteLength(domain, "utf8") +
        (item.publishedAt ? Buffer.byteLength(item.publishedAt, "utf8") : 0);

      const remainingBytes = this.maxTotalOutputBytes - usedBytes;
      if (remainingBytes <= 0 || baseBytes > remainingBytes) {
        break;
      }

      const snippetBudget = Math.min(
        this.maxSnippetBytes,
        Math.max(0, remainingBytes - baseBytes),
      );
      const snippet = truncateToUtf8Bytes(item.snippet, snippetBudget);
      const itemBytes = baseBytes + Buffer.byteLength(snippet, "utf8");

      bounded.push({
        title,
        url: item.url,
        domain,
        snippet,
        ...(item.publishedAt !== undefined
          ? { publishedAt: item.publishedAt }
          : {}),
      });
      usedBytes += itemBytes;
    }

    return bounded;
  }

  private boundInstantAnswer(
    instant: WebSearchInstantAnswer,
  ): WebSearchInstantAnswer {
    const heading = instant.heading
      ? truncateToUtf8Bytes(instant.heading, this.maxTitleBytes)
      : undefined;
    const abstract = instant.abstract
      ? truncateToUtf8Bytes(instant.abstract, this.maxInstantAnswerBytes)
      : undefined;
    const source = instant.source
      ? truncateToUtf8Bytes(instant.source, this.maxTitleBytes)
      : undefined;
    const sourceUrl =
      instant.sourceUrl &&
      Buffer.byteLength(instant.sourceUrl, "utf8") <= this.maxUrlBytes
        ? instant.sourceUrl
        : undefined;
    const relatedTopics = instant.relatedTopics
      ?.filter((t) => Buffer.byteLength(t.url, "utf8") <= this.maxUrlBytes)
      .slice(0, defaultMaxRelatedTopics)
      .map((t) => ({
        text: truncateToUtf8Bytes(t.text, defaultMaxRelatedTopicTextBytes),
        url: t.url,
      }));

    return {
      ...(heading !== undefined ? { heading } : {}),
      ...(abstract !== undefined ? { abstract } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(sourceUrl !== undefined ? { sourceUrl } : {}),
      ...(relatedTopics && relatedTopics.length > 0 ? { relatedTopics } : {}),
    };
  }

  private warn(message: string): void {
    this.onWarning?.(message);
  }

  private getEnv(name: string): string | undefined {
    const val = this.env[name]?.trim();
    return val ? val : undefined;
  }

  private getCredential(provider: WebSearchProviderId): string | undefined {
    switch (provider) {
      case "searxng":
        return normalizeHttpUrl(this.getEnv("HERNEX_SEARXNG_URL")) ?? undefined;
      case "brave":
        return (
          this.getEnv("BRAVE_SEARCH_API_KEY") ?? this.getEnv("BRAVE_API_KEY")
        );
      case "serper":
        return this.getEnv("SERPER_API_KEY");
      case "tavily":
        return this.getEnv("TAVILY_API_KEY");
      case "exa":
        return this.getEnv("EXA_API_KEY");
      case "firecrawl":
        return this.getEnv("FIRECRAWL_API_KEY");
      case "parallel":
        return this.getEnv("PARALLEL_API_KEY");
      case "tinyfish":
        return this.getEnv("TINYFISH_API_KEY");
      case "duckduckgo":
        return undefined;
    }
  }

  private getKnownSecrets(): string[] {
    const secrets: string[] = [];
    for (const id of configuredProviderOrder) {
      if (id === "searxng") {
        continue;
      }
      const cred = this.getCredential(id);
      if (cred) {
        secrets.push(cred);
      }
    }
    return secrets;
  }

  private isKeyOnlyProvider(provider: WebSearchProviderId): boolean {
    return (
      provider === "searxng" || provider === "brave" || provider === "serper"
    );
  }

  private getPinnedProvider(): WebSearchProviderId | undefined {
    const raw = this.getEnv("HERNEX_WEBSEARCH_PROVIDER")?.toLowerCase();
    if (!raw || raw === "auto") {
      return undefined;
    }
    if (validProviderIds.has(raw as WebSearchProviderId)) {
      return raw as WebSearchProviderId;
    }
    this.warn(
      `Ignoring invalid HERNEX_WEBSEARCH_PROVIDER="${raw}". Falling back to auto routing.`,
    );
    return undefined;
  }

  private pruneExpiredCooldowns(nowMs: number): void {
    for (const [id, until] of this.cooldowns) {
      if (until <= nowMs) {
        this.cooldowns.delete(id);
      }
    }
  }

  private buildCandidateOrder(nowMs: number): WebSearchProviderId[] {
    const pinned = this.getPinnedProvider();
    if (pinned) {
      if (this.isKeyOnlyProvider(pinned) && !this.getCredential(pinned)) {
        throw new WebSearchProviderError(
          `Pinned webSearch provider "${pinned}" is missing its required environment configuration.`,
          { isAuthError: true },
        );
      }
      return [pinned];
    }

    this.pruneExpiredCooldowns(nowMs);

    const configuredKeyed: WebSearchProviderId[] = [];
    for (const id of configuredProviderOrder) {
      if (this.getCredential(id) && !this.cooldowns.has(id)) {
        configuredKeyed.push(id);
      }
    }

    const availableKeyless = keylessProviderIds.filter(
      (id) => !configuredKeyed.includes(id) && !this.cooldowns.has(id),
    );
    const shuffledKeyless = [...availableKeyless];
    for (let i = shuffledKeyless.length - 1; i > 0; i--) {
      const j = Math.floor(this.randomFn() * (i + 1));
      const tmp = shuffledKeyless[i]!;
      shuffledKeyless[i] = shuffledKeyless[j]!;
      shuffledKeyless[j] = tmp;
    }

    const combined: WebSearchProviderId[] = [
      ...configuredKeyed,
      ...shuffledKeyless,
    ];
    if (!this.cooldowns.has("duckduckgo")) {
      combined.push("duckduckgo");
    }

    if (combined.length > 0) {
      return combined;
    }

    // Last resort when every provider is on cooldown.
    return [...keylessProviderIds, "duckduckgo"];
  }

  private deleteCacheEntry(key: string): void {
    const existing = this.cache.get(key);
    if (!existing) {
      return;
    }
    this.cache.delete(key);
    this.cacheBytes = Math.max(0, this.cacheBytes - existing.sizeBytes);
  }

  private pruneExpiredCache(nowMs: number): void {
    for (const [key, entry] of this.cache) {
      if (nowMs - entry.timestamp >= this.cacheTtlMs) {
        this.deleteCacheEntry(key);
      }
    }
  }

  private setCacheEntry(
    key: string,
    output: Omit<WebSearchQueryOutput, "cached" | "durationMs">,
    nowMs: number,
  ): void {
    this.pruneExpiredCache(nowMs);
    this.deleteCacheEntry(key);

    if (this.cacheMaxEntries <= 0 || this.cacheMaxBytes <= 0) {
      return;
    }

    const sizeBytes =
      Buffer.byteLength(key, "utf8") +
      Buffer.byteLength(JSON.stringify(output), "utf8");
    if (sizeBytes > this.cacheMaxBytes) {
      return;
    }

    while (
      this.cache.size >= this.cacheMaxEntries ||
      this.cacheBytes + sizeBytes > this.cacheMaxBytes
    ) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.deleteCacheEntry(oldestKey);
    }

    this.cache.set(key, {
      timestamp: nowMs,
      sizeBytes,
      output,
    });
    this.cacheBytes += sizeBytes;
  }

  private getCacheKey(input: NormalizedProviderContext): string {
    return JSON.stringify({
      q: input.query.toLowerCase(),
      limit: input.limit,
      offset: input.offset,
      time: input.time ?? "all",
      allowed: [...input.allowedDomains].sort(),
      blocked: [...input.blockedDomains].sort(),
      pinned: this.getPinnedProvider() ?? "auto",
    });
  }

  private async fetchChecked(
    url: string,
    init: RequestInit,
    provider: WebSearchProviderId,
    hasExplicitKey: boolean,
  ): Promise<string> {
    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      throw new WebSearchProviderError(
        `${provider} request failed: ${redactSecrets(rawMessage, this.getKnownSecrets())}`,
        { cooldownMs: transientCooldownMs },
      );
    }

    if (!response.ok) {
      const nowMs = this.nowFn();
      const bodySnippet = (await response.text().catch(() => "")).slice(0, 300);
      const isAuthError =
        hasExplicitKey && (response.status === 401 || response.status === 403);
      throw new WebSearchProviderError(
        `${provider} returned HTTP ${response.status}${bodySnippet ? `: ${redactSecrets(bodySnippet, this.getKnownSecrets())}` : ""}`,
        {
          status: response.status,
          cooldownMs: cooldownForStatus(
            response.status,
            response.headers.get("retry-after"),
            nowMs,
          ),
          isAuthError,
        },
      );
    }

    return await readBoundedText(response, this.maxResponseBytes);
  }

  private async callMcpTool(
    endpoint: string,
    toolName: string,
    args: Record<string, unknown>,
    headers: Record<string, string>,
    provider: WebSearchProviderId,
    hasExplicitKey: boolean,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const bodyText = await this.fetchChecked(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: toolName, arguments: args },
        }),
        signal,
      },
      provider,
      hasExplicitKey,
    );

    const extracted = extractMcpJsonRpcResult(bodyText);
    if (!extracted) {
      throw new WebSearchProviderError(
        `${provider} returned an empty or invalid MCP response`,
        { cooldownMs: transientCooldownMs },
      );
    }
    if ("error" in extracted) {
      throw new WebSearchProviderError(`${provider}: ${extracted.error}`, {
        cooldownMs: quotaCooldownMs,
      });
    }
    const result = extracted.result;
    if (!result || typeof result !== "object") {
      throw new WebSearchProviderError(
        `${provider} returned non-object result`,
        { cooldownMs: transientCooldownMs },
      );
    }
    const resultRecord = result as Record<string, unknown>;
    if (resultRecord.isError === true) {
      const content = Array.isArray(resultRecord.content)
        ? resultRecord.content
            .map((item) =>
              item &&
              typeof item === "object" &&
              typeof (item as Record<string, unknown>).text === "string"
                ? ((item as Record<string, unknown>).text as string)
                : "",
            )
            .filter(Boolean)
            .join("\n")
        : "";
      throw new WebSearchProviderError(
        `${provider} reported tool error${content ? `: ${redactSecrets(content.slice(0, 300), this.getKnownSecrets())}` : ""}`,
        { cooldownMs: quotaCooldownMs },
      );
    }
    return resultRecord;
  }

  private async initializeTinyFishSession(
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<string> {
    const endpoint = "https://agent.tinyfish.ai/mcp";
    let initRes: Response;
    try {
      initRes = await this.fetchFn(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "hernex", version: "1.0" },
          },
        }),
        signal,
      });
    } catch (err) {
      throw new WebSearchProviderError(
        `tinyfish initialize failed: ${redactSecrets(err instanceof Error ? err.message : String(err), this.getKnownSecrets())}`,
        { cooldownMs: transientCooldownMs },
      );
    }
    if (!initRes.ok) {
      throw new WebSearchProviderError(
        `tinyfish initialize returned HTTP ${initRes.status}`,
        {
          status: initRes.status,
          cooldownMs: cooldownForStatus(
            initRes.status,
            initRes.headers.get("retry-after"),
            this.nowFn(),
          ),
          isAuthError: initRes.status === 401 || initRes.status === 403,
        },
      );
    }
    await initRes.body?.cancel().catch(() => {});
    const sessionId = initRes.headers.get("mcp-session-id");
    if (!sessionId) {
      throw new WebSearchProviderError(
        "tinyfish initialize did not return Mcp-Session-Id",
        { cooldownMs: transientCooldownMs },
      );
    }
    await this.fetchChecked(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
          "Mcp-Session-Id": sessionId,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
        signal,
      },
      "tinyfish",
      true,
    );
    return sessionId;
  }

  private async fetchDuckDuckGoInstantAnswer(
    query: string,
    signal: AbortSignal,
  ): Promise<WebSearchInstantAnswer | undefined> {
    try {
      const apiUrl = new URL("https://api.duckduckgo.com/");
      apiUrl.searchParams.set("q", query);
      apiUrl.searchParams.set("format", "json");
      apiUrl.searchParams.set("no_html", "1");
      apiUrl.searchParams.set("no_redirect", "1");

      const response = await this.fetchFn(apiUrl.toString(), {
        method: "GET",
        headers: {
          "User-Agent": getRandomUserAgent(this.randomFn),
          Accept: "application/json",
        },
        signal,
      });

      if (!response.ok) {
        return undefined;
      }

      const body = await readBoundedText(response, this.maxResponseBytes);
      const data = JSON.parse(body) as {
        readonly Heading?: string;
        readonly Abstract?: string;
        readonly AbstractSource?: string;
        readonly AbstractURL?: string;
        readonly RelatedTopics?: readonly {
          readonly Text?: string;
          readonly FirstURL?: string;
        }[];
      };

      if (
        !data.Abstract &&
        (!data.RelatedTopics || data.RelatedTopics.length === 0)
      ) {
        return undefined;
      }

      const relatedTopics =
        data.RelatedTopics?.filter(
          (t): t is { readonly Text: string; readonly FirstURL: string } =>
            typeof t.Text === "string" && typeof t.FirstURL === "string",
        ).map((topic) => ({
          text: topic.Text,
          url: topic.FirstURL,
        })) ?? [];

      return {
        ...(data.Heading ? { heading: data.Heading } : {}),
        ...(data.Abstract ? { abstract: data.Abstract } : {}),
        ...(data.AbstractSource ? { source: data.AbstractSource } : {}),
        ...(data.AbstractURL ? { sourceUrl: data.AbstractURL } : {}),
        ...(relatedTopics.length > 0 ? { relatedTopics } : {}),
      };
    } catch {
      return undefined;
    }
  }

  private async executeDuckDuckGo(
    ctx: NormalizedProviderContext,
  ): Promise<ProviderExecutionResult> {
    if (this.enableJitter) {
      await applyHumanJitter(this.randomFn, ctx.signal);
    }

    const instantPromise =
      ctx.offset === 0
        ? this.fetchDuckDuckGoInstantAnswer(ctx.query, ctx.signal)
        : Promise.resolve(undefined);

    const primaryUrl = new URL("https://html.duckduckgo.com/html/");
    primaryUrl.searchParams.set("q", ctx.query);
    if (ctx.offset > 0) {
      primaryUrl.searchParams.set("s", String(ctx.offset));
    }
    const df = mapDuckDuckGoTimeFilter(ctx.time);
    if (df) {
      primaryUrl.searchParams.set("df", df);
    }
    // SafeSearch is always enforced to strict ("1").
    primaryUrl.searchParams.set("kp", "1");

    let sawAnomalyOrRateLimit = false;
    let primaryError: Error | undefined;

    try {
      const response = await this.fetchFn(primaryUrl.toString(), {
        method: "GET",
        headers: buildRealisticBrowserHeaders(this.randomFn),
        signal: ctx.signal,
      });

      if (response.status === 429) {
        sawAnomalyOrRateLimit = true;
        primaryError = new WebSearchProviderError(
          "duckduckgo html endpoint returned HTTP 429",
          { status: 429, cooldownMs: duckDuckGoAnomalyCooldownMs },
        );
      } else if (response.ok) {
        const html = await readBoundedText(response, this.maxResponseBytes);
        if (isDuckDuckGoAnomalyHtml(html)) {
          sawAnomalyOrRateLimit = true;
          primaryError = new WebSearchProviderError(
            "duckduckgo html endpoint returned anomaly challenge",
            { cooldownMs: duckDuckGoAnomalyCooldownMs },
          );
        } else {
          const parsed = parseDuckDuckGoHtmlResults(html);
          if (parsed.items.length > 0) {
            const instantAnswer = await instantPromise;
            return {
              items: parsed.items,
              ...(parsed.nextOffset !== undefined
                ? { nextOffset: parsed.nextOffset }
                : {}),
              ...(instantAnswer !== undefined ? { instantAnswer } : {}),
            };
          }
        }
      } else {
        primaryError = new WebSearchProviderError(
          `duckduckgo html endpoint returned HTTP ${response.status}`,
          { status: response.status, cooldownMs: transientCooldownMs },
        );
      }
    } catch (err) {
      primaryError =
        err instanceof Error ? err : new Error(String(err ?? "Unknown"));
    }

    // Fallback to lite.duckduckgo.com
    const liteBody = new URLSearchParams();
    liteBody.set("q", ctx.query);
    if (ctx.offset > 0) {
      liteBody.set("s", String(ctx.offset));
    }
    if (df) {
      liteBody.set("df", df);
    }
    // SafeSearch is always enforced to strict ("1").
    liteBody.set("kp", "1");

    let liteResponse: Response;
    try {
      liteResponse = await this.fetchFn("https://lite.duckduckgo.com/lite/", {
        method: "POST",
        headers: {
          ...buildRealisticBrowserHeaders(this.randomFn),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: liteBody.toString(),
        signal: ctx.signal,
      });
    } catch (err) {
      throw new WebSearchProviderError(
        `DuckDuckGo search failed: ${err instanceof Error ? err.message : String(err)}`,
        {
          cooldownMs: sawAnomalyOrRateLimit
            ? duckDuckGoAnomalyCooldownMs
            : transientCooldownMs,
        },
      );
    }

    if (liteResponse.status === 429) {
      throw new WebSearchProviderError(
        "duckduckgo lite endpoint returned HTTP 429",
        { status: 429, cooldownMs: duckDuckGoAnomalyCooldownMs },
      );
    }

    if (!liteResponse.ok) {
      throw (
        primaryError ??
        new WebSearchProviderError(
          `duckduckgo lite endpoint returned HTTP ${liteResponse.status}`,
          {
            status: liteResponse.status,
            cooldownMs: sawAnomalyOrRateLimit
              ? duckDuckGoAnomalyCooldownMs
              : transientCooldownMs,
          },
        )
      );
    }

    const liteHtml = await readBoundedText(liteResponse, this.maxResponseBytes);
    if (isDuckDuckGoAnomalyHtml(liteHtml)) {
      throw new WebSearchProviderError(
        "duckduckgo lite endpoint returned anomaly challenge",
        { cooldownMs: duckDuckGoAnomalyCooldownMs },
      );
    }

    const parsed = parseDuckDuckGoLiteResults(liteHtml);
    if (parsed.items.length === 0) {
      throw (
        primaryError ??
        new WebSearchProviderError("duckduckgo returned no organic results", {
          cooldownMs: sawAnomalyOrRateLimit
            ? duckDuckGoAnomalyCooldownMs
            : transientCooldownMs,
        })
      );
    }

    const instantAnswer = await instantPromise;
    return {
      items: parsed.items,
      ...(parsed.nextOffset !== undefined
        ? { nextOffset: parsed.nextOffset }
        : {}),
      ...(instantAnswer !== undefined ? { instantAnswer } : {}),
    };
  }

  private async executeProvider(
    provider: WebSearchProviderId,
    ctx: NormalizedProviderContext,
  ): Promise<ProviderExecutionResult> {
    if (provider === "duckduckgo") {
      return await this.executeDuckDuckGo(ctx);
    }

    const key = this.getCredential(provider);
    const hasExplicitKey = Boolean(key);
    const domainQuery = buildQueryWithDomains(
      ctx.query,
      ctx.allowedDomains,
      ctx.blockedDomains,
    );
    const fetchCount = Math.min(maxLimit, ctx.offset + ctx.limit + 1);

    switch (provider) {
      case "searxng": {
        if (!key) {
          throw new WebSearchProviderError(
            "HERNEX_SEARXNG_URL is not configured.",
            { isAuthError: true },
          );
        }
        const url = new URL(`${key}/search`);
        url.searchParams.set("q", domainQuery);
        url.searchParams.set("format", "json");
        url.searchParams.set("safesearch", "2");
        url.searchParams.set(
          "pageno",
          String(Math.floor(ctx.offset / ctx.limit) + 1),
        );
        if (ctx.time) {
          url.searchParams.set("time_range", ctx.time);
        }
        const body = await this.fetchChecked(
          url.toString(),
          {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: ctx.signal,
          },
          provider,
          true,
        );
        const data = JSON.parse(body) as {
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        const items = (data.results ?? [])
          .filter(
            (r): r is { title?: string; url: string; content?: string } =>
              typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => ({
            title: r.title?.trim() || r.url,
            url: r.url,
            domain: extractDomainFromUrl(r.url),
            snippet: r.content?.trim() ?? "",
          }));
        return { items };
      }

      case "brave": {
        if (!key) {
          throw new WebSearchProviderError("BRAVE_SEARCH_API_KEY is missing.", {
            isAuthError: true,
          });
        }
        const params = new URLSearchParams({
          q: domainQuery,
          count: String(Math.min(20, ctx.limit + 1)),
          safesearch: "strict",
        });
        const pageOffset = Math.min(9, Math.floor(ctx.offset / ctx.limit));
        if (pageOffset > 0) {
          params.set("offset", String(pageOffset));
        }
        if (ctx.time) {
          const freshness: Record<Exclude<SearchTimeFilter, "all">, string> = {
            day: "pd",
            week: "pw",
            month: "pm",
            year: "py",
          };
          params.set("freshness", freshness[ctx.time]);
        }
        const body = await this.fetchChecked(
          `https://api.search.brave.com/res/v1/web/search?${params.toString()}`,
          {
            method: "GET",
            headers: {
              "X-Subscription-Token": key,
              Accept: "application/json",
            },
            signal: ctx.signal,
          },
          provider,
          true,
        );
        const data = JSON.parse(body) as {
          web?: {
            results?: Array<{
              title?: string;
              url?: string;
              description?: string;
            }>;
          };
        };
        const items = (data.web?.results ?? [])
          .filter(
            (r): r is { title?: string; url: string; description?: string } =>
              typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => ({
            title: stripHtmlTags(r.title ?? "") || r.url,
            url: r.url,
            domain: extractDomainFromUrl(r.url),
            snippet: stripHtmlTags(r.description ?? ""),
          }));
        return { items };
      }

      case "serper": {
        if (!key) {
          throw new WebSearchProviderError("SERPER_API_KEY is missing.", {
            isAuthError: true,
          });
        }
        const tbsMap: Record<Exclude<SearchTimeFilter, "all">, string> = {
          day: "qdr:d",
          week: "qdr:w",
          month: "qdr:m",
          year: "qdr:y",
        };
        const page = Math.floor(ctx.offset / ctx.limit) + 1;
        const body = await this.fetchChecked(
          "https://google.serper.dev/search",
          {
            method: "POST",
            headers: {
              "X-API-KEY": key,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              q: domainQuery,
              num: Math.min(20, ctx.limit + 1),
              safe: "active",
              ...(page > 1 ? { page } : {}),
              ...(ctx.time ? { tbs: tbsMap[ctx.time] } : {}),
            }),
            signal: ctx.signal,
          },
          provider,
          true,
        );
        const data = JSON.parse(body) as {
          organic?: Array<{ title?: string; link?: string; snippet?: string }>;
        };
        const items = (data.organic ?? [])
          .filter(
            (r): r is { title?: string; link: string; snippet?: string } =>
              typeof r.link === "string" && r.link.trim().length > 0,
          )
          .map((r) => ({
            title: r.title?.trim() || r.link,
            url: r.link,
            domain: extractDomainFromUrl(r.link),
            snippet: r.snippet?.trim() ?? "",
          }));
        return { items };
      }

      case "tavily": {
        const body = await this.fetchChecked(
          "https://api.tavily.com/search",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              "X-Client-Name": "hernex",
              ...(key
                ? { Authorization: `Bearer ${key}` }
                : { "X-Tavily-Access-Mode": "keyless" }),
            },
            body: JSON.stringify({
              query: ctx.query,
              search_depth: "basic",
              chunks_per_source: 3,
              max_results: Math.min(20, fetchCount),
              ...(ctx.time ? { time_range: ctx.time } : {}),
              ...(ctx.allowedDomains.length > 0
                ? { include_domains: ctx.allowedDomains }
                : {}),
              ...(ctx.blockedDomains.length > 0
                ? { exclude_domains: ctx.blockedDomains }
                : {}),
            }),
            signal: ctx.signal,
          },
          provider,
          hasExplicitKey,
        );
        const data = JSON.parse(body) as {
          results?: Array<{
            title?: string;
            url?: string;
            content?: string;
            published_date?: string;
          }>;
        };
        const items = (data.results ?? [])
          .filter(
            (
              r,
            ): r is {
              title?: string;
              url: string;
              content?: string;
              published_date?: string;
            } => typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => {
            const publishedAt = toIsoDateIfValid(r.published_date);
            return {
              title: r.title?.trim() || r.url,
              url: r.url,
              domain: extractDomainFromUrl(r.url),
              snippet: r.content?.trim() ?? "",
              ...(publishedAt !== undefined ? { publishedAt } : {}),
            };
          });
        return { items };
      }

      case "exa": {
        const url = new URL("https://mcp.exa.ai/mcp");
        if (key) {
          url.searchParams.set("exaApiKey", key);
        }
        const exaArgs: Record<string, unknown> = {
          query: domainQuery,
          numResults: fetchCount,
        };
        if (ctx.time) {
          exaArgs.startPublishedDate = timeFilterStartIso(
            ctx.time,
            this.nowFn(),
          );
        }
        const result = await this.callMcpTool(
          url.toString(),
          "web_search_exa",
          exaArgs,
          {},
          provider,
          hasExplicitKey,
          ctx.signal,
        );
        const text = extractFirstTextContent(result);
        return { items: text ? parseExaTextResults(text) : [] };
      }

      case "firecrawl": {
        const result = await this.callMcpTool(
          "https://mcp.firecrawl.dev/v2/mcp",
          "firecrawl_search",
          { query: domainQuery, limit: fetchCount },
          key ? { Authorization: `Bearer ${key}` } : {},
          provider,
          hasExplicitKey,
          ctx.signal,
        );
        const text = extractFirstTextContent(result);
        if (!text) {
          return { items: [] };
        }
        const parsed = JSON.parse(text) as {
          data?: {
            web?: Array<{
              url?: string;
              title?: string | null;
              description?: string | null;
            }>;
          };
        };
        const items = (parsed.data?.web ?? [])
          .filter(
            (
              r,
            ): r is {
              url: string;
              title?: string | null;
              description?: string | null;
            } => typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => ({
            title: r.title?.trim() || r.url,
            url: r.url,
            domain: extractDomainFromUrl(r.url),
            snippet: r.description?.trim() ?? "",
          }));
        return { items };
      }

      case "parallel": {
        const result = await this.callMcpTool(
          "https://search.parallel.ai/mcp",
          "web_search",
          { objective: domainQuery, search_queries: [domainQuery] },
          key ? { Authorization: `Bearer ${key}` } : {},
          provider,
          hasExplicitKey,
          ctx.signal,
        );
        const structured = result.structuredContent as
          | {
              results?: Array<{
                url?: string;
                title?: string | null;
                publish_date?: string | null;
                excerpts?: string[];
              }>;
            }
          | undefined;
        const items = (structured?.results ?? [])
          .filter(
            (
              r,
            ): r is {
              url: string;
              title?: string | null;
              publish_date?: string | null;
              excerpts?: string[];
            } => typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => {
            const publishedAt = toIsoDateIfValid(r.publish_date);
            return {
              title: r.title?.trim() || r.url,
              url: r.url,
              domain: extractDomainFromUrl(r.url),
              snippet: Array.isArray(r.excerpts)
                ? r.excerpts.join("\n\n").trim()
                : "",
              ...(publishedAt !== undefined ? { publishedAt } : {}),
            };
          });
        return { items };
      }

      case "tinyfish": {
        const headers: Record<string, string> = key
          ? { "X-API-Key": key }
          : { "X-TinyFish-Access-Mode": "keyless" };
        if (key) {
          const sessionId = await this.initializeTinyFishSession(
            headers,
            ctx.signal,
          );
          headers["Mcp-Session-Id"] = sessionId;
        }
        const result = await this.callMcpTool(
          "https://agent.tinyfish.ai/mcp",
          "search",
          { query: domainQuery },
          headers,
          provider,
          hasExplicitKey,
          ctx.signal,
        );
        const text = extractFirstTextContent(result);
        if (!text) {
          return { items: [] };
        }
        const parsed = JSON.parse(text) as {
          results?: Array<{ url?: string; title?: string; snippet?: string }>;
        };
        const items = (parsed.results ?? [])
          .filter(
            (r): r is { url: string; title?: string; snippet?: string } =>
              typeof r.url === "string" && r.url.trim().length > 0,
          )
          .map((r) => ({
            title: r.title?.trim() || r.url,
            url: r.url,
            domain: extractDomainFromUrl(r.url),
            snippet: r.snippet?.trim() ?? "",
          }));
        return { items };
      }
    }
  }
}

/**
 * Factory helper function to create a configured {@link WebSearchAccess} instance.
 *
 * @param options - Optional runtime, caching, timeout, and testability overrides.
 * @returns An initialized {@link WebSearchAccess} instance.
 */
export function createWebSearchAccess(
  options?: WebSearchAccessOptions,
): WebSearchAccess {
  return new WebSearchAccess(options);
}
