import { Input, Label } from "web";

export const WithLabel = () => (
  <div className="flex w-full max-w-sm flex-col gap-1">
    <Label htmlFor="input-course">Course name</Label>
    <Input id="input-course" placeholder="Pebble Beach Golf Links" />
  </div>
);

export const FilledAndDisabled = () => (
  <div className="flex flex-col gap-3 w-full max-w-sm">
    <div className="flex flex-col gap-1">
      <Label htmlFor="input-yardage">Hole 7 yardage</Label>
      <Input id="input-yardage" defaultValue="412" />
    </div>
    <div className="flex flex-col gap-1">
      <Label htmlFor="input-slope">Slope rating</Label>
      <Input id="input-slope" disabled defaultValue="132" />
    </div>
  </div>
);

export const ErrorState = () => (
  <div className="flex w-full max-w-sm flex-col gap-1">
    <Label htmlFor="input-score">Round score</Label>
    <Input
      id="input-score"
      aria-invalid="true"
      defaultValue="150"
      placeholder="Enter your score"
    />
    <p className="text-xs" style={{ color: "var(--destructive)" }}>
      Score must be between 18 and 130.
    </p>
  </div>
);

export const InputTypes = () => (
  <div className="grid grid-cols-1 gap-3 w-full max-w-sm">
    <Input type="search" placeholder="Search courses near Monterey" />
    <Input type="number" placeholder="Par (e.g. 4)" />
  </div>
);
