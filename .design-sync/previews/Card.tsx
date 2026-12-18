import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Separator,
} from "web";

export const RoundSummary = () => (
  <Card className="w-full max-w-sm">
    <CardHeader>
      <CardTitle>Harding Park — Round 12</CardTitle>
      <CardDescription>Sunday, Jul 27 · 18 holes · Blue tees</CardDescription>
      <CardAction>
        <Badge variant="secondary">+6</Badge>
      </CardAction>
    </CardHeader>
    <CardContent>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Fairways hit</span>
        <span className="font-semibold">9 / 14</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Greens in regulation</span>
        <span className="font-semibold">8 / 18</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Putts</span>
        <span className="font-semibold">31</span>
      </div>
    </CardContent>
    <CardFooter className="gap-2">
      <Button className="flex-1">View playbook</Button>
      <Button variant="outline">Share</Button>
    </CardFooter>
  </Card>
);

export const ClubRecommendation = () => (
  <Card className="w-full max-w-sm">
    <CardHeader>
      <CardTitle>Hole 7 · Par 4</CardTitle>
      <CardDescription>Dogleg left, water short right of green</CardDescription>
    </CardHeader>
    <CardContent>
      <div className="flex items-baseline gap-2">
        <span className="gp-yardage-lg">156</span>
        <span className="gp-yardage-unit">yds adjusted</span>
      </div>
      <Separator className="my-3" />
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Recommended club</span>
        <span className="font-semibold">7 Iron</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Aim</span>
        <span className="font-semibold">Center, favor left</span>
      </div>
    </CardContent>
  </Card>
);
