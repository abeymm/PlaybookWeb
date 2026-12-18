import { Separator } from "web";

export const RoundStatRows = () => (
  <div className="flex flex-col gap-3 max-w-sm">
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Fairways hit</span>
      <span className="font-semibold text-foreground">9 / 14</span>
    </div>
    <Separator />
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Greens in regulation</span>
      <span className="font-semibold text-foreground">8 / 18</span>
    </div>
    <Separator />
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Putts</span>
      <span className="font-semibold text-foreground">31</span>
    </div>
  </div>
);

export const InlineHoleStats = () => (
  <div className="flex h-5 items-center gap-3">
    <span className="text-sm font-medium text-foreground">Par 4</span>
    <Separator orientation="vertical" />
    <span className="text-sm text-muted-foreground">412 yds</span>
    <Separator orientation="vertical" />
    <span className="text-sm text-muted-foreground">Blue tees</span>
  </div>
);

export const TeeCardSummary = () => (
  <div className="flex flex-col gap-3 max-w-sm rounded-lg border bg-card p-4">
    <div className="flex h-5 items-center gap-3">
      <span className="text-sm font-semibold text-foreground">Round 12</span>
      <Separator orientation="vertical" />
      <span className="text-sm text-muted-foreground">18 holes</span>
      <Separator orientation="vertical" />
      <span className="text-sm text-muted-foreground">Championship tees</span>
    </div>
    <Separator />
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Score to par</span>
      <span className="font-semibold text-foreground">+6</span>
    </div>
  </div>
);
