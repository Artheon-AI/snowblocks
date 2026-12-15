import {
  getHealth,
  HealthCheckError,
  type HealthResponse,
  type SnowblocksApiClient,
} from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Server,
  WifiOff,
} from "lucide-react";
import { useRef, useState } from "react";

import { SnowblocksMark } from "@/components/snowblocks-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export type InstanceStatusScreenProps = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
};

type AttemptMeta = {
  attemptNumber: number;
  checkedAt: Date;
  durationMs: number;
};

type ViewState = "checking" | "connected" | "unavailable";

function describeFailure(error: unknown): { summary: string; detail: string } {
  if (error instanceof HealthCheckError) {
    switch (error.kind) {
      case "network_error":
        return {
          summary: "Unreachable",
          detail:
            "Could not reach the local server. Confirm the Rust server is running on the target address, then retry.",
        };
      case "invalid_response":
        return {
          summary: "Invalid payload",
          detail:
            "The target answered, but its response did not match the Snowblocks health contract (status: \"ok\"). Check that another service is not listening on this port.",
        };
      case "http_error":
        return {
          summary:
            error.statusCode !== undefined
              ? `HTTP ${String(error.statusCode)}`
              : "HTTP error",
          detail: `The local server answered with HTTP ${String(error.statusCode ?? "error")} instead of a healthy status.`,
        };
      case "timeout":
        return {
          summary: "Timed out",
          detail:
            "The local server did not respond before the health check timed out. Confirm it is healthy and retry.",
        };
      case "aborted":
        return {
          summary: "Cancelled",
          detail: "The health check was interrupted before completing. Retry to send a fresh request.",
        };
    }
  }

  return {
    summary: "Failed",
    detail: error instanceof Error ? error.message : "The health check failed unexpectedly.",
  };
}

function formatClockTime(date: Date): string {
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function InstanceStatusScreen({
  apiBaseUrl,
  apiClient,
}: InstanceStatusScreenProps) {
  const attemptCounterRef = useRef(0);
  const [attemptCount, setAttemptCount] = useState(0);
  const [lastAttempt, setLastAttempt] = useState<AttemptMeta | null>(null);

  const healthQuery = useQuery<HealthResponse, Error>({
    queryKey: ["instance-health", apiBaseUrl],
    queryFn: async ({ signal }) => {
      const startedAt = performance.now();

      try {
        const health = await getHealth({ client: apiClient, signal });
        const completedAttempt = attemptCounterRef.current + 1;
        attemptCounterRef.current = completedAttempt;
        setAttemptCount(completedAttempt);
        setLastAttempt({
          attemptNumber: completedAttempt,
          checkedAt: new Date(),
          durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
        });
        return health;
      } catch (error) {
        if (!(error instanceof HealthCheckError && error.kind === "aborted")) {
          const completedAttempt = attemptCounterRef.current + 1;
          attemptCounterRef.current = completedAttempt;
          setAttemptCount(completedAttempt);
          setLastAttempt({
            attemptNumber: completedAttempt,
            checkedAt: new Date(),
            durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
          });
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  const viewState: ViewState =
    healthQuery.isFetching || healthQuery.isPending
      ? "checking"
      : healthQuery.isError
        ? "unavailable"
        : healthQuery.data.status === "ok"
          ? "connected"
          : "unavailable";

  const failure = viewState === "unavailable" ? describeFailure(healthQuery.error) : null;
  const isChecking = viewState === "checking";

  function handleRetry(): void {
    void healthQuery.refetch({ cancelRefetch: true });
  }

  const accentBarClass =
    viewState === "connected"
      ? "bg-emerald-500"
      : viewState === "unavailable"
        ? "bg-rose-500"
        : "bg-slate-400";

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-lg">
        <Card className="overflow-hidden" aria-busy={isChecking}>
          <div className={`h-1 w-full transition-colors duration-200 ${accentBarClass}`} />

          <CardHeader className="flex-row items-center justify-between gap-4 space-y-0">
            <div className="flex min-w-0 items-center gap-3">
              <SnowblocksMark className="size-9 shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.18)]" />
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-ink-subtle">
                  Local Instance
                </p>
                <h1 className="font-display text-lg font-semibold tracking-tight text-ink">
                  Snowblocks
                </h1>
              </div>
            </div>

            {viewState === "connected" ? (
              <Badge variant="connected" className="shrink-0">
                <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Connected
              </Badge>
            ) : viewState === "unavailable" ? (
              <Badge variant="unavailable" className="shrink-0">
                <span className="size-1.5 rounded-full bg-rose-500" aria-hidden="true" />
                Unavailable
              </Badge>
            ) : (
              <Badge variant="checking" className="shrink-0">
                <Loader2
                  className="size-3 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Checking
              </Badge>
            )}
          </CardHeader>

          <div className="px-6 pt-5 sm:px-7">
            <Separator />
          </div>

          <CardContent className="space-y-5">
            <section
              aria-live="polite"
              role="status"
              className="flex items-start gap-3.5"
            >
              {viewState === "connected" ? (
                <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                </div>
              ) : viewState === "unavailable" ? (
                <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-rose-200/80 bg-rose-50 text-rose-700">
                  {healthQuery.error instanceof HealthCheckError &&
                  healthQuery.error.kind === "network_error" ? (
                    <WifiOff className="size-5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="size-5" aria-hidden="true" />
                  )}
                </div>
              ) : (
                <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700">
                  <Loader2
                    className="size-5 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                </div>
              )}

              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-base font-semibold tracking-tight text-ink">
                  {viewState === "connected"
                    ? "Connected to local instance"
                    : viewState === "unavailable"
                      ? "Local instance unavailable"
                      : "Checking local instance"}
                </h2>

                {viewState === "connected" ? (
                  <p className="text-sm leading-relaxed text-ink-muted">
                    This running server answered{" "}
                    <code className="whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-ink">
                      GET /api/health
                    </code>{" "}
                    with{" "}
                    <code className="whitespace-nowrap rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-xs text-emerald-800">
                      status: &quot;{healthQuery.data?.status}&quot;
                    </code>
                    .
                  </p>
                ) : viewState === "unavailable" ? (
                  <p role="alert" className="text-sm leading-relaxed text-rose-800">
                    {failure?.detail}
                  </p>
                ) : (
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Sending a fresh uncached request to the selected local instance.
                  </p>
                )}
              </div>
            </section>

            <dl className="divide-y divide-line/70 rounded-xl border border-line bg-surface-subtle">
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-subtle">
                  <Server className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  Target instance
                </dt>
                <dd className="min-w-0 font-mono text-xs font-medium text-ink break-all sm:text-right">
                  {apiBaseUrl}
                </dd>
              </div>

              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-xs font-medium text-ink-subtle">Endpoint</dt>
                <dd className="font-mono text-xs text-ink-muted sm:text-right">
                  GET /api/health
                </dd>
              </div>

              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-xs font-medium text-ink-subtle">Latest result</dt>
                <dd className="font-mono text-xs tabular-nums text-ink-muted sm:text-right">
                  {viewState === "checking" ? (
                    "Waiting for response…"
                  ) : viewState === "connected" && lastAttempt ? (
                    <span className="text-emerald-800">
                      ok · {lastAttempt.durationMs} ms · {formatClockTime(lastAttempt.checkedAt)}
                    </span>
                  ) : failure && lastAttempt ? (
                    <span className="text-rose-700">
                      {failure.summary} · {formatClockTime(lastAttempt.checkedAt)}
                    </span>
                  ) : (
                    failure?.summary ?? "Pending"
                  )}
                </dd>
              </div>
            </dl>
          </CardContent>

          <CardFooter>
            <p className="font-mono text-xs tabular-nums text-ink-subtle">
              {attemptCount > 0 ? `Check #${String(attemptCount)}` : "Ready"} · No cache
            </p>

            <Button
              type="button"
              onClick={handleRetry}
              disabled={isChecking}
              variant={viewState === "unavailable" ? "default" : "outline"}
              className="w-full sm:w-auto"
            >
              <RefreshCw
                className={`size-4 ${isChecking ? "animate-spin motion-reduce:animate-none" : ""}`}
                aria-hidden="true"
              />
              {isChecking ? "Checking…" : "Retry"}
            </Button>
          </CardFooter>
        </Card>

        <p className="mt-4 text-center text-xs text-ink-subtle">
          Shared Snowblocks client · Direct loopback connection
        </p>
      </div>
    </main>
  );
}
