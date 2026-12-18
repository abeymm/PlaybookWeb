import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "web";

export const ClubPicker = () => (
  <div className="flex flex-col gap-2 max-w-sm">
    <label className="text-sm font-medium text-foreground">Club</label>
    <Select defaultValue="7-iron">
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Select a club" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="driver">Driver</SelectItem>
        <SelectItem value="3-wood">3-Wood</SelectItem>
        <SelectItem value="7-iron">7-Iron</SelectItem>
        <SelectItem value="pw">Pitching Wedge</SelectItem>
        <SelectItem value="putter">Putter</SelectItem>
      </SelectContent>
    </Select>
  </div>
);

export const DisabledTeeSet = () => (
  <div className="flex flex-col gap-2 max-w-sm">
    <label className="text-sm font-medium text-muted-foreground">Tee set (locked)</label>
    <Select defaultValue="championship" disabled>
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Select tee set" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="championship">Championship</SelectItem>
        <SelectItem value="blue">Blue</SelectItem>
        <SelectItem value="white">White</SelectItem>
        <SelectItem value="red">Red</SelectItem>
      </SelectContent>
    </Select>
  </div>
);

export const SmallHolePicker = () => (
  <div className="flex flex-col gap-2 max-w-sm">
    <label className="text-xs font-medium text-muted-foreground">Hole</label>
    <Select defaultValue="7">
      <SelectTrigger size="sm" className="w-fit">
        <SelectValue placeholder="Hole" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="6">Hole 6</SelectItem>
        <SelectItem value="7">Hole 7</SelectItem>
        <SelectItem value="8">Hole 8</SelectItem>
      </SelectContent>
    </Select>
  </div>
);
