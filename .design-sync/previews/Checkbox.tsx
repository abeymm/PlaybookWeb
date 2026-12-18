import { Checkbox } from "web";
import { Label } from "web";

export const States = () => (
  <div className="flex flex-wrap items-center gap-6">
    <div className="flex items-center gap-2">
      <Checkbox id="cb-checked" defaultChecked />
      <Label htmlFor="cb-checked">Checked</Label>
    </div>
    <div className="flex items-center gap-2">
      <Checkbox id="cb-unchecked" />
      <Label htmlFor="cb-unchecked">Unchecked</Label>
    </div>
    <div className="flex items-center gap-2">
      <Checkbox id="cb-disabled" disabled />
      <Label htmlFor="cb-disabled">Disabled</Label>
    </div>
    <div className="flex items-center gap-2">
      <Checkbox id="cb-disabled-checked" disabled defaultChecked />
      <Label htmlFor="cb-disabled-checked">Disabled checked</Label>
    </div>
  </div>
);

export const RoundSettings = () => (
  <div className="w-full max-w-sm rounded-lg border bg-card p-4">
    <p className="mb-3 text-sm font-semibold">Round settings</p>
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Checkbox id="setting-gps" defaultChecked />
        <Label htmlFor="setting-gps">Track GPS distances</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="setting-handicap" defaultChecked />
        <Label htmlFor="setting-handicap">Apply handicap strokes</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="setting-wind" />
        <Label htmlFor="setting-wind">Show wind adjustment</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="setting-leaderboard" disabled />
        <Label htmlFor="setting-leaderboard">Live leaderboard (offline)</Label>
      </div>
    </div>
  </div>
);

export const ClubBagSelection = () => (
  <div className="w-full max-w-sm rounded-lg border bg-card p-4">
    <p className="mb-3 text-sm font-semibold">Clubs in bag</p>
    <div className="grid grid-cols-2 gap-2">
      <div className="flex items-center gap-2">
        <Checkbox id="club-driver" defaultChecked />
        <Label htmlFor="club-driver">Driver</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="club-3wood" defaultChecked />
        <Label htmlFor="club-3wood">3-Wood</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="club-7iron" defaultChecked />
        <Label htmlFor="club-7iron">7-Iron</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="club-lw" />
        <Label htmlFor="club-lw">Lob Wedge</Label>
      </div>
    </div>
  </div>
);
