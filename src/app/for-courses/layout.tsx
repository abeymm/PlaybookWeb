import type { Metadata } from "next";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbSchema, webPageSchema } from "@/lib/structuredData";
import { canonical, OG_IMAGE, OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from "@/lib/seo";

const title = "Golf Playbook for Courses — Branded Yardage Books & Strategy Guides";
const description =
  "Give golfers at your course a printed strategy book made with your Head Pro. A QR code opens the same plan in the free Golf Playbook app. You set the price.";
const path = "/for-courses";

export const metadata: Metadata = {
  title: "For Courses — Branded Yardage Books & Strategy Guides",
  description,
  alternates: canonical(path),
  openGraph: {
    title,
    description,
    url: path,
    type: "website",
    images: [{ url: OG_IMAGE, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [OG_IMAGE],
  },
};

export default function ForCoursesLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <JsonLd
        id="ld-for-courses-page"
        data={webPageSchema({ title, description, path })}
      />
      <JsonLd
        id="ld-for-courses-breadcrumb"
        data={breadcrumbSchema([
          { name: "Home", url: "/" },
          { name: "For Courses", url: path },
        ])}
      />
      {children}
    </>
  );
}
