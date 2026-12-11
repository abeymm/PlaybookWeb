"use client";

// CurrentLane — one card per course now running: stage strip, hole grid, optional log tail.

import { useEffect, useState } from "react";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import { pickHoleToShow } from "@/lib/localflow/pipeline/holemap";
import { formatDuration, shortKey, stageClass } from "@/lib/localflow/pipeline/format";
import type { CurrentCard, StageCell } from "@/lib/localflow/pipeline/types";
import HoleGrid from "./HoleGrid";
import HoleMap from "./HoleMap";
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

function Card({ card, runId, pollStamp }: { card: CurrentCard; runId: string; pollStamp: string }) {
  const [showLog, setShowLog] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const shown = pickHoleToShow({ selected, holes: card.holes });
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
      <HoleGrid holes={card.holes} shown={shown?.n ?? null} onPick={setSelected} />
      <HoleMap card={card} runId={runId} selected={selected} pollStamp={pollStamp} onFollowLatest={() => setSelected(null)} />
      <button type="button" onClick={() => setShowLog((v) => !v)} className="self-start text-xs underline">
        {showLog ? "Hide log" : "Show log"}
      </button>
      {showLog && <LogTail runId={runId} courseKey={card.key} poll />}
    </li>
  );
}

export default function CurrentLane({ cards, runId, pollStamp }: { cards: CurrentCard[]; runId: string; pollStamp: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Current">
      <h2 className="text-sm font-semibold">Current ({cards.length})</h2>
      {cards.length === 0 && <p className="text-xs text-muted-foreground">Nothing running.</p>}
      <ul className="flex flex-col gap-2">
        {cards.map((c) => (
          <Card key={`${c.key}:${c.attempt}`} card={c} runId={runId} pollStamp={pollStamp} />
        ))}
      </ul>
    </section>
  );
}
