import { Badge } from "web";

export const Variants = () => (
  <div className="flex items-center gap-3">
    <Badge>Par 4</Badge>
    <Badge variant="secondary">Championship</Badge>
    <Badge variant="destructive">Hazard</Badge>
    <Badge variant="outline">412 yds</Badge>
  </div>
);

export const CourseTiers = () => (
  <div className="flex items-center gap-3">
    <Badge style={{ backgroundColor: "var(--gp-tier-gold)", color: "#fff", borderColor: "transparent" }}>
      Gold · Full strategy
    </Badge>
    <Badge style={{ backgroundColor: "var(--gp-tier-silver)", color: "#fff", borderColor: "transparent" }}>
      Silver · Basic
    </Badge>
    <Badge style={{ backgroundColor: "var(--gp-tier-unclassified)", color: "#fff", borderColor: "transparent" }}>
      Unclassified
    </Badge>
  </div>
);

export const Statuses = () => (
  <div className="flex items-center gap-3">
    <Badge style={{ backgroundColor: "var(--gp-success)", color: "#fff", borderColor: "transparent" }}>
      Synced
    </Badge>
    <Badge style={{ backgroundColor: "var(--gp-warning)", color: "#fff", borderColor: "transparent" }}>
      GPS drift
    </Badge>
    <Badge variant="outline">Hole 7 of 18</Badge>
  </div>
);
