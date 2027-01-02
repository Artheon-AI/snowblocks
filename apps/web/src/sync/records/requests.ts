import type { SnowblocksApiClient, components } from "@snowblocks/api-client";

import { privateRequest } from "@/lib/api";
import { knownRefusal } from "@/lib/refusal";
import { asSent, knownFrom } from "./newcomers";
import { withPaths } from "./paths";
import type { FieldRefused, Follows, OptionRefused, Query, Requests, Writes } from "./types";

type Schemas = components["schemas"];

/** Those that changed because of a save, for whoever wants to say so. */
const following = (also: Schemas["SavedRecord"][]): { follows?: Follows[] } =>
  also.length
    ? {
        follows: also.map(({ kind, id, replaced, follows = [], effect }) => ({
          ...{ kind, id, fields: [...replaced.map(({ field }) => field), ...follows] },
          ...(effect && { effect }),
        })),
      }
    : {};

/** What the engine asks one server for, as one membership. */
export function requestsOf(
  client: SnowblocksApiClient,
  workspace: Schemas["WorkspaceContext"],
  /** The server refused to say something. The request that follows changes learns why. */
  refused: () => void,
): Requests & Writes {
  const options = (ms: number) => ({
    ...privateRequest,
    signal: AbortSignal.timeout(ms),
    params: { path: { workspace_id: workspace.workspace_id } },
  });
  /** The answer, null if the server refused to give one, or nothing when nobody answered. */
  async function asking<T>(
    request: Promise<{ data?: T; error?: { error?: string }; response: Response }>,
  ): Promise<T | null | undefined> {
    try {
      const answer = await request;
      if (answer.data || !knownRefusal(answer)) return answer.data;
      refused();
      return null;
    } catch {
      return undefined;
    }
  }
  /** The same for whoever asks once, and goes on without an answer either way. */
  const reading = async <T>(request: Parameters<typeof asking<T>>[0]) =>
    (await asking(request)) ?? undefined;
  /** A cell says "Today" by the clock of whoever looks. */
  const seenHere = ({ shown }: { shown?: string[] | undefined }) =>
    shown && { time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  const from = (cursor?: string) => (cursor === undefined ? {} : { cursor });
  /** Save what somebody did to records that are there, all or none. */
  async function together(
    operation_id: string,
    records: Schemas["SaveRecords"]["records"],
  ): ReturnType<Requests["move"]> {
    try {
      const answer = await client.POST("/api/workspaces/{workspace_id}/records/save", {
        ...options(15_000),
        body: { workspace, operation_id, records },
      });
      if (answer.data) {
        const { records, revision, mark, without_next_step: leaves = [] } = answer.data;
        const taken = records.flatMap((record) => record.taken ?? []);
        const saved = records.map(({ id, version, replaced }) => ({
          ...{ id, version, isChanged: replaced.length > 0 },
        }));
        return { taken, saved, leaves, ...(revision && mark && { revision, mark }) };
      }
      const problem = knownRefusal(answer);
      if (!problem) return undefined;
      const first =
        answer.error && "problems" in answer.error ? answer.error.problems[0] : undefined;
      if (!first) refused();
      return { problem: first?.reason ?? problem };
    } catch {
      // Nobody answered.
      return undefined;
    }
  }
  /** What the records of a kind can say. */
  const describing = (what: { kind: string; trash?: boolean; counts?: boolean }) =>
    asking(
      client.POST("/api/workspaces/{workspace_id}/records/fields", {
        ...options(10_000),
        body: { workspace, ...what },
      }),
    );
  /** What a board is asked for. */
  const boarded = ({ sort, where, any, search }: Query) => ({
    ...(sort && { sort }),
    ...(where && { where }),
    ...(any && { any }),
    ...(search && { search }),
  });
  return {
    list: (query, cursor) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/records/list", {
          ...options(10_000),
          body: {
            workspace,
            ...query,
            ...seenHere(query),
            ...from(cursor),
            worth: true,
            runs: true,
          },
        }),
      ),
    ids: (query, cursor) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/records/ids", {
          ...options(10_000),
          body: { workspace, ...query, ...seenHere(query), ...from(cursor) },
        }),
      ),
    board: (query) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/crm/pipeline", {
          ...options(10_000),
          body: { workspace, ...boarded(query) },
        }),
      ),
    column: (query, stage, cursor) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/crm/pipeline/stage", {
          ...options(10_000),
          body: { workspace, stage, cursor, ...boarded(query) },
        }),
      ),
    hits: ({ search = "", ...query }, cursor) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/records/hits", {
          ...options(10_000),
          body: { workspace, ...query, search, ...seenHere(query), ...from(cursor) },
        }),
      ),
    read: (ids, short = false, lines) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/records/read", {
          ...options(10_000),
          body: {
            workspace,
            ids,
            short,
            ...(lines !== undefined && { lines }),
            worth: true,
            runs: true,
          },
        }),
      ),
    subjects: (kind, search) =>
      reading(
        client.POST("/api/workspaces/{workspace_id}/records/subjects", {
          ...options(10_000),
          body: { workspace, kind, search },
        }),
      ),
    history: ({ kind, id, fields, show }, cursor, limit) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/records/history", {
          ...options(10_000),
          body: {
            workspace,
            ...(id && { id }),
            // Only changes say something of a field.
            ...(kind && (fields ? { show: "change", fields } : show && { show })),
            ...(limit !== undefined && { limit }),
            ...from(cursor),
          },
        }),
      ),
    async fields(kind) {
      const described = await describing({ kind });
      return described && withPaths(described.fields, described.paths);
    },
    async trashedFields(kind) {
      const described = await describing({ kind, trash: true });
      return described && described.fields;
    },
    async countedFields(kind) {
      const described = await describing({ kind, counts: true });
      if (!described) return described;
      const filled = described.fields.map(({ field, filled }) => [field, filled ?? 0] as const);
      return { records: described.records ?? 0, filled: Object.fromEntries(filled) };
    },
    similar: (kind, add) =>
      reading(
        client.POST("/api/workspaces/{workspace_id}/records/similar", {
          ...options(10_000),
          body: {
            workspace,
            ...(typeof add === "string"
              ? { called: { kind, name: add } }
              : { draft: { kind, add } }),
          },
        }),
      ),
    async add(operation_id, records) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/save", {
          ...options(15_000),
          body: { workspace, operation_id, records },
        });
        // Something new always has a revision.
        if (answer.data) {
          const { records, also, revision, mark } = answer.data;
          // A company that was added with its deal can follow from it as well.
          const follows = following([...records, ...also]);
          return { ...answer.data, ...follows, revision: revision!, mark: mark! };
        }
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        const problems = answer.error && "problems" in answer.error ? answer.error.problems : [];
        if (!problems.length) refused();
        return { problem, problems };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    change: (operation, all) =>
      together(
        operation,
        all.map(({ edit, ...record }) => ({ ...record, edit: edit.map(asSent) })),
      ),
    async put(operation_id, records, worth = false) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/save", {
          ...options(15_000),
          body: { workspace, operation_id, records, worth },
        });
        if (answer.data) {
          const { records, revision, mark, also, sums } = answer.data;
          const cards = records.map(({ id, version, stood }) => ({
            ...{ id, version },
            ...(stood && { stood }),
          }));
          return {
            ...{ records: cards, ...following(also) },
            ...(sums && { sums }),
            ...(revision && mark && { revision, mark }),
          };
        }
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        const problems = answer.error && "problems" in answer.error ? answer.error.problems : [];
        if (!problems.length) refused();
        return { problem, problems };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    async option(operation_id, change) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/options/change", {
          // As for `erase`: every record that has it gets another one.
          ...options(65_000),
          body: { workspace, operation_id, ...change },
        });
        if (answer.data) {
          const { records, revision, mark, job } = answer.data;
          return { records, ...(revision && mark && { revision, mark }), ...(job && { job }) };
        }
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        if (problem === "forbidden" || problem === "unauthorized") refused();
        const { error: _, ...more } = answer.error as { error: string } & Omit<
          OptionRefused,
          "problem"
        >;
        return { problem, ...more };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    async field(operation_id, change) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/fields/change", {
          ...options(15_000),
          body: { workspace, operation_id, ...change },
        });
        if (answer.data) {
          const { field, revision, mark, job } = answer.data;
          const { key, name } = field;
          return {
            ...{ field: key, name },
            ...(revision && mark && { revision, mark }),
            ...(job && { job }),
          };
        }
        const problem = knownRefusal(answer);
        if (problem === "forbidden" || problem === "unauthorized") refused();
        if (!problem) return undefined;
        const { error: _, ...more } = answer.error as { error: string } & Omit<
          FieldRefused,
          "problem"
        >;
        return { problem, ...more };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    move: (operation, all, to) =>
      together(
        operation,
        all.map(({ kind, id }) => ({
          ...{ kind, id },
          ...(to === "done" || to === "open"
            ? { finish: to === "done" }
            : { trash: to === "trash" }),
        })),
      ),
    async erase(operation_id, id, saw) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/erase", {
          // Longer than the instance takes at most. Whoever gives up earlier undoes it.
          ...options(65_000),
          body: { workspace, operation_id, ids: [id], ...(saw && { saw }) },
        });
        if (answer.data) return answer.data;
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        const first =
          answer.error && "problems" in answer.error ? answer.error.problems[0] : undefined;
        if (!first) refused();
        return { problem: first?.reason ?? problem };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    async large(operation_id, what) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/change", {
          // It finds all of them and holds them before it answers.
          ...options(65_000),
          body: { workspace, operation_id, ...what, ...seenHere(what) },
        });
        if (answer.data) return answer.data;
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        const { error } = answer;
        if (error && "error" in error && error.error === "count_changed")
          return { problem, records: error.records };
        refused();
        return { problem };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    job: (id) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/jobs/show", {
          ...options(10_000),
          body: { workspace, id },
        }),
      ),
    stopJob: (id) =>
      asking(
        client.POST("/api/workspaces/{workspace_id}/jobs/stop", {
          ...options(10_000),
          body: { workspace, id },
        }),
      ),
    async undo(operation_id, id, part) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/undo", {
          // As for `erase`: it can bring a stage back with all of its deals.
          ...options(65_000),
          body: { workspace, operation_id, id, ...part },
        });
        if (answer.data) return answer.data;
        const problem = knownRefusal(answer);
        if (problem) refused();
        return problem && { problem };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    mentions: (id) =>
      reading(
        client.POST("/api/workspaces/{workspace_id}/records/mentions", {
          ...options(10_000),
          body: { workspace, ids: [id] },
        }),
      ),
    stays: async (id) => {
      const read = client.POST("/api/workspaces/{workspace_id}/records/read", {
        ...options(10_000),
        body: { workspace, ids: [id], stays: true },
      });
      return (await reading(read))?.stays?.[id];
    },
    run: (run, cursor) =>
      reading(
        client.POST("/api/workspaces/{workspace_id}/records/run", {
          ...options(10_000),
          body: { workspace, run, ...from(cursor) },
        }),
      ),
    async keepRun(run) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/run/keep", {
          ...options(10_000),
          body: { workspace, run },
        });
        if (answer.response.ok) return "kept";
        if (!knownRefusal(answer)) return undefined;
        refused();
        return "refused";
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    async write(operation_id, kind, id, what, isLast = false) {
      const body = { workspace, operation_id, records: [{ kind, id, ...what }] };
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/save", {
          ...options(15_000),
          // The browser takes no more than 64 KB along.
          keepalive: isLast && JSON.stringify(body).length < 20_000,
          body,
        });
        if (answer.data) {
          const { records, revision, mark, joined } = answer.data;
          const [{ version, conflicts = [] }] = records as [(typeof records)[number]];
          return {
            version,
            conflicts,
            ...(joined && { joined }),
            ...(revision && mark && { revision, mark }),
          };
        }
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        if (answer.error && "problems" in answer.error && answer.error.problems.length)
          return {
            problems: answer.error.problems.map(({ field, reason }) => ({
              ...{ field: field ?? undefined, problem: reason },
            })),
          };
        refused();
        return { problems: [{ problem }] };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
    async save(operation_id, kind, id, edit, version) {
      try {
        const answer = await client.POST("/api/workspaces/{workspace_id}/records/save", {
          ...options(15_000),
          body: {
            ...{ workspace, operation_id },
            records: [{ kind, id, version, edit: edit.map(asSent) }],
          },
        });
        if (answer.data) {
          const { records, revision, mark, also } = answer.data;
          const [{ version, replaced }] = records as [(typeof records)[number]];
          const known = knownFrom(edit, replaced ?? []);
          const point = revision && mark && { revision, mark };
          return { version, known, ...following(also), ...point };
        }
        const problem = knownRefusal(answer);
        if (!problem) return undefined;
        const first =
          answer.error && "problems" in answer.error ? answer.error.problems[0] : undefined;
        if (first) return { problem: first.reason, has: first.has ?? undefined };
        refused();
        return { problem };
      } catch {
        // Nobody answered.
        return undefined;
      }
    },
  };
}
