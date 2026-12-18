import { Button } from "web";
import { MapPin, Play, Trash2 } from "lucide-react";

export const Variants = () => (
  <div className="flex flex-wrap items-center gap-3">
    <Button>Start round</Button>
    <Button variant="secondary">View course</Button>
    <Button variant="outline">Edit clubs</Button>
    <Button variant="ghost">Skip hole</Button>
    <Button variant="link">Course rules</Button>
    <Button variant="destructive">Delete round</Button>
  </div>
);

export const Sizes = () => (
  <div className="flex flex-wrap items-center gap-3">
    <Button size="sm">Add shot</Button>
    <Button>Start round</Button>
    <Button size="lg">
      <Play data-slot="icon" />
      Play Pebble Beach
    </Button>
    <Button size="icon" aria-label="Drop pin">
      <MapPin />
    </Button>
  </div>
);

export const States = () => (
  <div className="flex flex-wrap items-center gap-3">
    <Button disabled>Round in progress</Button>
    <Button variant="outline" disabled>
      Offline
    </Button>
    <Button variant="destructive" size="sm">
      <Trash2 />
      Remove
    </Button>
  </div>
);
