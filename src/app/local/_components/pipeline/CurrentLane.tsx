"use client";

// CurrentLane — one card per course now running: stage strip, hole grid, optional log tail.

import { useState } from "react";
import { Chip } from "@/app/admin/_components/ui";
import { pickHoleToShow } from "@/lib/localflow/pipeline/holemap";
import { courseHref, shortKey } from "@/lib/localflow/pipeline/format";
import type { CurrentCard } from "@/lib/localflow/pipeline/types";
import Link from "next/link";
import Elapsed from "./Elapsed";
import HoleGrid from "./HoleGrid";
import HoleMap from "./HoleMap";
import LogTail from "./LogTail";
import StageStrip from "./StageStrip";

function Card({ card, runId, pollStamp }: { card: CurrentCard; runId: string; pollStamp: string }) {
  const [showLog, setShowLog] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const shown = pickHoleToShow({ selected, holes: card.holes });
  return (
    <li className="flex flex-col gap-2 rounded border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <Link href={courseHref(runId, card.key)} className="min-w-0 flex-1 truncate text-sm font-medium underline" title={card.key}>
          {card.name ?? shortKey(card.key)}
        </Link>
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
