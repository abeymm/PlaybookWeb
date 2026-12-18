import { Separator, ThemeToggle } from "web";

export const Standalone = () => (
  <div className="flex items-center justify-center p-4">
    <ThemeToggle />
  </div>
);

export const SettingsRow = () => (
  <div className="flex items-center justify-between max-w-sm w-full rounded-lg border bg-card p-4">
    <div className="flex flex-col">
      <span className="text-sm font-medium text-foreground">Appearance</span>
      <span className="text-xs text-muted-foreground">
        Match system, or force light / dark
      </span>
    </div>
    <ThemeToggle />
  </div>
);

export const SettingsList = () => (
  <div className="flex flex-col max-w-sm w-full rounded-lg border bg-card">
    <div className="flex items-center justify-between p-4">
      <span className="text-sm text-foreground">Theme</span>
      <ThemeToggle />
    </div>
    <Separator />
    <div className="flex items-center justify-between p-4">
      <span className="text-sm text-foreground">Distance units</span>
      <span className="text-sm text-muted-foreground">Yards</span>
    </div>
  </div>
);
