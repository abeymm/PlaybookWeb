import { Label, Input, Checkbox } from "web";

export const WithInput = () => (
  <div className="flex w-full max-w-sm flex-col gap-1">
    <Label htmlFor="label-tee-time">Tee time</Label>
    <Input id="label-tee-time" type="time" defaultValue="07:40" />
  </div>
);

export const WithCheckbox = () => (
  <div className="flex items-center gap-2">
    <Checkbox id="label-cart" defaultChecked />
    <Label htmlFor="label-cart">Reserve a golf cart</Label>
  </div>
);

export const DisabledField = () => (
  <div className="flex w-full max-w-sm flex-col gap-1">
    <Label htmlFor="label-caddie">Caddie name</Label>
    <Input id="label-caddie" disabled defaultValue="Not assigned" />
  </div>
);

export const RequiredField = () => (
  <div className="flex w-full max-w-sm flex-col gap-1">
    <Label htmlFor="label-handicap">
      Handicap index
      <span className="text-muted-foreground">(required)</span>
    </Label>
    <Input id="label-handicap" placeholder="e.g. 12.4" />
  </div>
);
