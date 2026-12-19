/**
 * @fileoverview Built-in tool for web searching backed by {@link WebSearchAccess}.
 * Routes queries across configured keyed providers, a shuffled keyless MCP/API pool,
 * and a balanced DuckDuckGo fallback while enforcing always-on SafeSearch, bounded
 * LRU caching, and fail-soft Markdown formatting.
 * @packageDocumentation
 */

import { z } from "zod";
import type { AgentTool } from "./AgentTool.js";
import type { ToolExecutionContext } from "./ToolExecutionContext.js";
import {
  createWebSearchAccess,
  type SearchTimeFilter,
  type WebSearchAccess,
  type WebSearchFetch,
  type WebSearchInstantAnswer,
  type WebSearchProviderId,
  type WebSearchResultItem,
} from "./internal/webSearchAccess.js";
import { webSearchDescription } from "./prompts.js";

/**
 * Zod schema defining the uniform input contract shared across all search providers.
 */
export const webSearchInputSchema = z.object({
  query: z
    .string()
    .min(1, "Search query cannot be empty.")
    .describe("The search query terms to find on the web."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(25)
    .optional()
    .describe(
      "Maximum number of search results to return (1-25, default: 10).",
    ),
  offset: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      "Pagination offset index for results (e.g. 0 for first page, 10 for second page).",
    ),
  time: z
    .enum(["all", "day", "week", "month", "year"])
    .optional()
    .describe(
      "Time range filter for results: 'day' (past 24h), 'week' (past 7 days), 'month', 'year', or 'all'.",
    ),
  allowedDomains: z
    .array(z.string())
    .optional()
    .describe(
      "Optional whitelist of domain names to restrict results to (e.g. ['github.com', 'wikipedia.org']).",
    ),
  blockedDomains: z
    .array(z.string())
    .optional()
    .describe("Optional blacklist of domain names to exclude from results."),
});

/**
 * Inferred input type for {@link WebSearchTool} parameters.
 */
export type WebSearchInput = z.infer<typeof webSearchInputSchema>;

/**
 * Structured output returned by {@link WebSearchTool} upon execution.
 */
export interface WebSearchOutput {
  /**
   * The query string that was searched.
   */
  readonly query: string;

  /**
   * Provider that fulfilled the search request (omitted on fail-soft error).
   */
  readonly provider?: WebSearchProviderId | undefined;

  /**
   * Normalized organic search result items with clean canonical URLs.
   */
  readonly results: readonly WebSearchResultItem[];

  /**
   * Total number of results returned in this response batch.
   */
  readonly totalResults: number;

  /**
   * Current 0-based pagination offset.
   */
  readonly offset: number;

  /**
   * Next pagination offset index if additional result pages are available.
   */
  readonly nextOffset?: number | undefined;

  /**
   * Whether subsequent pages of search results exist.
   */
  readonly hasNextPage: boolean;

  /**
   * Whether this response was served from the in-memory LRU cache.
   */
  readonly cached: boolean;

  /**
   * Duration of the search execution in milliseconds.
   */
  readonly durationMs: number;

  /**
   * Optional instant answer summary when returned by the DuckDuckGo fallback.
   */
  readonly instantAnswer?: WebSearchInstantAnswer | undefined;

  /**
   * Clean Markdown representation of all search results and instant answers.
   */
  readonly content: string;
}

/**
 * Configuration options for initializing a {@link WebSearchTool} instance.
 */
export interface WebSearchToolOptions {
  /**
   * Optional pre-configured {@link WebSearchAccess} engine instance.
   */
  readonly access?: WebSearchAccess | undefined;

  /**
   * In-memory cache time-to-live in milliseconds. Defaults to 15 minutes.
   */
  readonly cacheTtlMs?: number | undefined;

  /**
   * Optional custom fetch implementation for testing or sandboxing.
   */
  readonly customFetch?: WebSearchFetch | undefined;

  /**
   * Whether to enable human-like timing jitter before DuckDuckGo fallback requests.
   * Defaults to true.
   */
  readonly enableJitter?: boolean | undefined;

  /**
   * Optional environment map supplying provider keys and pinning.
   * Defaults to `process.env`.
   */
  readonly env?: Record<string, string | undefined> | undefined;

  /**
   * Optional diagnostic callback invoked on provider failover or ignored config.
   */
  readonly onWarning?: ((message: string) => void) | undefined;
}

/**
 * Formats normalized search results and optional instant answers into clean Markdown.
 *
 * @param query - Original search query.
 * @param provider - Provider that fulfilled the query.
 * @param results - Normalized search result items.
 * @param offset - Current 0-based offset.
 * @param hasNextPage - Whether additional pages exist.
 * @param nextOffset - Offset for the next page, if any.
 * @param instantAnswer - Optional instant answer metadata.
 * @returns Clean Markdown representation.
 */
function formatResultsMarkdown(
  query: string,
  provider: WebSearchProviderId,
  results: readonly WebSearchResultItem[],
  offset: number,
  hasNextPage: boolean,
  nextOffset: number | undefined,
  instantAnswer?: WebSearchInstantAnswer,
): string {
  const lines: string[] = [`## Web Search Results for "${query}"`];
  lines.push(
    `_Provider: ${provider} | Showing ${results.length} result(s) starting at offset ${offset}_`,
  );

  if (instantAnswer?.abstract) {
    lines.push("");
    lines.push(`### Instant Answer: ${instantAnswer.heading ?? query}`);
    lines.push(instantAnswer.abstract);
    if (instantAnswer.sourceUrl) {
      lines.push(
        `_Source: [${instantAnswer.source ?? "Source"}](${instantAnswer.sourceUrl})_`,
      );
    }
  }

  if (results.length === 0) {
    lines.push("");
    lines.push(`_No matching web search results found for "${query}"._`);
    return lines.join("\n").trim();
  }

  lines.push("");
  for (let i = 0; i < results.length; i++) {
    const item = results[i]!;
    const rank = offset + i + 1;
    const dateSuffix = item.publishedAt
      ? ` (${item.publishedAt.slice(0, 10)})`
      : "";
    lines.push(`${rank}. **[${item.title}](${item.url})**${dateSuffix}`);
    if (item.snippet) {
      lines.push(`   ${item.snippet}`);
    }
    lines.push("");
  }

  if (hasNextPage && nextOffset !== undefined) {
    lines.push(
      `_More results available: call \`webSearch\` with \`offset: ${nextOffset}\`._`,
    );
  }

  return lines.join("\n").trim();
}

/**
 * Built-in agent tool for searching the web via {@link WebSearchAccess} with
 * multi-provider failover, always-on SafeSearch, bounded LRU caching, and a
 * balanced DuckDuckGo fallback.
 */
export class WebSearchTool implements AgentTool<
  typeof webSearchInputSchema,
  WebSearchOutput
> {
  /**
   * Static tool name identifier exposed to the registry and model.
   */
  public static readonly toolName = "webSearch";

  /**
   * Unique name of the tool in the agent registry.
   */
  public readonly name = WebSearchTool.toolName;

  /**
   * Detailed system instruction prompt describing the tool.
   */
  public readonly description = webSearchDescription;

  /**
   * Zod input schema for parameter validation.
   */
  public readonly inputSchema = webSearchInputSchema;

  /**
   * Backing multi-provider web search engine.
   */
  private readonly access: WebSearchAccess;

  /**
   * Creates a new {@link WebSearchTool} instance.
   *
   * @param options - Optional search engine and runtime overrides.
   */
  public constructor(options?: WebSearchToolOptions) {
    this.access =
      options?.access ??
      createWebSearchAccess({
        cacheTtlMs: options?.cacheTtlMs,
        fetchFn: options?.customFetch,
        enableJitter: options?.enableJitter,
        env: options?.env,
        onWarning: options?.onWarning,
      });
  }

  /**
   * Executes the web search operation with fail-soft Markdown error handling.
   *
   * @param parameters - Validated search parameters.
   * @param context - Execution context carrying `abortSignal`.
   * @returns Structured search output including formatted Markdown.
   */
  public async execute(
    parameters: WebSearchInput,
    context: ToolExecutionContext,
  ): Promise<WebSearchOutput> {
    const startTime = Date.now();

    try {
      const searchResult = await this.access.search(
        {
          query: parameters.query,
          limit: parameters.limit,
          offset: parameters.offset,
          time: parameters.time as SearchTimeFilter | undefined,
          allowedDomains: parameters.allowedDomains,
          blockedDomains: parameters.blockedDomains,
        },
        context.abortSignal,
      );

      return {
        ...searchResult,
        content: formatResultsMarkdown(
          searchResult.query,
          searchResult.provider,
          searchResult.results,
          searchResult.offset,
          searchResult.hasNextPage,
          searchResult.nextOffset,
          searchResult.instantAnswer,
        ),
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      return {
        query: parameters.query,
        results: [],
        totalResults: 0,
        offset: Math.max(0, Math.floor(parameters.offset ?? 0)),
        hasNextPage: false,
        cached: false,
        durationMs: Math.max(0, Date.now() - startTime),
        content:
          `## Web Search Error\n\n` +
          `Failed to retrieve search results for "${parameters.query}": ${errorMessage}\n\n` +
          `_Suggestion: Try rewording the query, removing restrictive filters, or using \`webFetch\` if you already have a specific URL._`,
      };
    }
  }
}

/**
 * Factory helper function to create a configured {@link WebSearchTool} instance.
 *
 * @param options - Optional configuration options for the search tool.
 * @returns An initialized {@link WebSearchTool} instance.
 */
export function createWebSearchTool(
  options?: WebSearchToolOptions,
): WebSearchTool {
  return new WebSearchTool(options);
}
