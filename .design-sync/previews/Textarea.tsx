import { Textarea, Label } from "web";

export const CourseNotes = () => (
  <div className="flex w-full max-w-md flex-col gap-1">
    <Label htmlFor="textarea-notes">Course notes</Label>
    <Textarea
      id="textarea-notes"
      defaultValue="Greens run fast in the afternoon. Bunkers on 14 are deeper than they look — take an extra club."
    />
  </div>
);

export const HoleStrategy = () => (
  <div className="flex w-full max-w-md flex-col gap-1">
    <Label htmlFor="textarea-strategy">Hole 12 strategy</Label>
    <Textarea id="textarea-strategy" placeholder="Dogleg left, 385 yards. Favor the right side off the tee to avoid the fairway bunker..." />
  </div>
);

export const Disabled = () => (
  <div className="flex w-full max-w-md flex-col gap-1">
    <Label htmlFor="textarea-locked">Round summary (locked)</Label>
    <Textarea
      id="textarea-locked"
      disabled
      defaultValue="Shot 82 at Torrey Pines South. Three-putted 18 for bogey."
    />
  </div>
);
