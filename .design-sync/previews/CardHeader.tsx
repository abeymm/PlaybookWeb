import {
  Badge,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "web";

export const CourseHeaderGold = () => (
  <Card className="w-full max-w-sm">
    <CardHeader>
      <CardTitle>Pebble Beach Golf Links</CardTitle>
      <CardDescription>Pebble Beach, CA</CardDescription>
      <CardAction>
        <Badge
          style={{ backgroundColor: "var(--gp-tier-gold)", color: "#fff", borderColor: "transparent" }}
        >
          Gold
        </Badge>
      </CardAction>
    </CardHeader>
    <CardContent>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Par</span>
        <span className="font-semibold text-foreground">72</span>
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Yardage</span>
        <span className="font-semibold text-foreground">6,828 yds</span>
      </div>
    </CardContent>
  </Card>
);

export const CourseHeaderSilver = () => (
  <Card className="w-full max-w-sm">
    <CardHeader>
      <CardTitle>Riverbend Municipal</CardTitle>
      <CardDescription>Ann Arbor, MI</CardDescription>
      <CardAction>
        <Badge
          style={{ backgroundColor: "var(--gp-tier-silver)", color: "#fff", borderColor: "transparent" }}
        >
          Silver
        </Badge>
      </CardAction>
    </CardHeader>
    <CardContent>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Par</span>
        <span className="font-semibold text-foreground">70</span>
      </div>
    </CardContent>
  </Card>
);

export const CourseHeaderDivider = () => (
  <Card className="w-full max-w-sm">
    <CardHeader className="border-b">
      <CardTitle>Bethpage Black</CardTitle>
      <CardDescription>Farmingdale, NY</CardDescription>
    </CardHeader>
    <CardContent>
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Tee</span>
        <span className="font-semibold text-foreground">Championship</span>
      </div>
    </CardContent>
  </Card>
);
