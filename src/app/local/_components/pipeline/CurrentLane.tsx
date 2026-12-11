"use client";

// CurrentLane — one card per course now running: stage strip, hole grid, optional log tail.

import { useEffect, useState } from "react";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import { formatDuration, holeCells, shortKey, stageClass } from "@/lib/localflow/pipeline/format";
import type { CurrentCard, StageCell } from "@/lib/localflow/pipeline/types";
import LogTail from "./LogTail";

function Elapsed({ startedAt, fallback, ticking }: { startedAt: string; fallback: number; ticking: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const start = Date.parse(startedAt);
  const seconds = ticking && !Number.isNaN(start) ? (now - start) / 1000 : fallback;
  return <span className="tabular-nums">{formatDuration(seconds)}</span>;
}

function StageStrip({ stages }: { stages: StageCell[] }) {
  return (
    <div className="flex flex-wrap gap-1" aria-label="Stages">
      {stages.map((s) => (
        <span
          key={s.name}
          title={`${s.name}: ${s.state}${s.seconds === null ? "" : `, ${formatDuration(s.seconds)}`}`}
          className={cn("rounded border px-1.5 py-0.5 text-[10px] leading-none", stageClass(s.state))}
        >
          {s.name}
        </span>
      ))}
    </div>
  );
}

function HoleGrid({ holes }: { holes: CurrentCard["holes"] }) {
  return (
    <div>
      <div className="mb-1 text-xs text-muted-foreground">
        holes {holes.done.length} / {holes.expected ?? "?"}
      </div>
      <div className="flex flex-wrap gap-1">
        {holeCells(holes).map((c) => (
          <span
            key={c.number}
            title={`Hole ${c.number}: ${c.state === "done" ? "done" : c.state === "kept" ? "kept from an earlier attempt" : "not yet"}`}
            className={cn(
              "flex h-5 w-5 items-center justify-center rounded-full border text-[10px] tabular-nums",
              c.state === "done" && "border-emerald-500 bg-emerald-500 text-white",
              c.state === "kept" && "border-emerald-500 text-emerald-700 dark:text-emerald-300",
              c.state === "empty" && "border-border/50 text-muted-foreground/50"
            )}
          >
            {c.number}
          </span>
        ))}
      </div>
    </div>
  );
}

function Card({ card, runId }: { card: CurrentCard; runId: string }) {
  const [showLog, setShowLog] = useState(false);
  return (
    <li className="flex flex-col gap-2 rounded border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={card.key}>{card.name ?? shortKey(card.key)}</span>
        {card.state && <span className="text-xs text-muted-foreground">{card.state}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>attempt {card.attempt}</span>
        <Elapsed startedAt={card.startedAt} fallback={card.elapsedSeconds} ticking={!card.stalled} />
        {card.stalled && (
          <Chip
            className="border-amber-500 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
            title="the batch is not running; this marker was left behind"
          >
            stalled
          </Chip>
        )}
      </div>
      <StageStrip stages={card.stages} />
      <HoleGrid holes={card.holes} />
      <button type="button" onClick={() => setShowLog((v) => !v)} className="self-start text-xs underline">
        {showLog ? "Hide log" : "Show log"}
      </button>
      {showLog && <LogTail runId={runId} courseKey={card.key} poll />}
    </li>
  );
}

export default function CurrentLane({ cards, runId }: { cards: CurrentCard[]; runId: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Current">
      <h2 className="text-sm font-semibold">Current ({cards.length})</h2>
      {cards.length === 0 && <p className="text-xs text-muted-foreground">Nothing running.</p>}
      <ul className="flex flex-col gap-2">
        {cards.map((c) => (
          <Card key={c.key} card={c} runId={runId} />
        ))}
      </ul>
    </section>
  );
}
