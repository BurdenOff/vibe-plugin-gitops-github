/**
 * BOFF-23756: pull requests carry their head branch, and the list can be
 * filtered by it so an AI session's branch can be linked to its PR.
 */
import { afterEach, describe, expect, mock, test } from "bun:test";

import { mapPullRequest } from "../src/mappers.js";
import { GitHubProvider } from "../src/provider.js";

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

function storage() {
  const store = new Map<string, string>();
  return {
    storage: {
      get: async (_ns: string, key: string) => store.get(key) ?? null,
      set: async (_ns: string, key: string, value: string) => {
        store.set(key, String(value));
      },
      delete: async (_ns: string, key: string) => store.delete(key),
    },
  } as never;
}

const ghPull = (n: number, ref: string) => ({
  id: n,
  number: n,
  title: `PR ${n}`,
  state: "closed" as const,
  merged_at: "2026-12-21T00:00:00Z",
  closed_at: "2026-12-21T00:00:00Z",
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-21T00:00:00Z",
  html_url: `https://github.com/o/r/pull/${n}`,
  head: { ref, sha: `sha${n}` },
  base: { ref: "main" },
});

describe("GitHub pull request head branch", () => {
  test("mapPullRequest maps head, base and closed time", () => {
    const pr = mapPullRequest(ghPull(7, "lane/x"));
    expect(pr.state).toBe("merged");
    expect(pr.headBranch).toBe("lane/x");
    expect(pr.headSha).toBe("sha7");
    expect(pr.baseBranch).toBe("main");
    expect(pr.closedAt).toBe("2026-12-21T00:00:00Z");
  });

  test("mapPullRequest leaves fields undefined when GitHub omits them", () => {
    const { head: _h, base: _b, closed_at: _c, ...bare } = ghPull(8, "x");
    const pr = mapPullRequest(bare);
    expect(pr.headBranch).toBeUndefined();
    expect(pr.headSha).toBeUndefined();
    expect(pr.closedAt).toBeUndefined();
  });

  test("listPullRequests sends owner:branch and filters the result", async () => {
    const urls: string[] = [];
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      urls.push(url);
      if (url.endsWith("/user")) {
        return new Response(JSON.stringify({ login: "o" }), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify([ghPull(1, "lane/x"), ghPull(2, "other")]),
        { headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const p = new GitHubProvider(storage());
    await p.saveCredentials({ kind: "pat", token: "ghp_test" });
    const prs = await p.listPullRequests("o/r", {
      state: "all",
      headBranch: "lane/x",
    });
    expect(prs.map((x) => x.number)).toEqual([1]);
    const listUrl = urls.find((u) => u.includes("/pulls?")) ?? "";
    expect(new URL(listUrl).searchParams.get("head")).toBe("o:lane/x");
    expect(new URL(listUrl).searchParams.get("state")).toBe("all");
  });
});
