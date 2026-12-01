import { Link } from "react-router-dom";
import BrandMark from "@/components/brand-mark.tsx";

const LINKS = [
  { to: "/pricing", label: "Pricing" },
  { to: "/terms", label: "Terms" },
  { to: "/privacy", label: "Privacy" },
];

export default function SiteFooter() {
  return (
    <footer className="relative mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 border-t px-6 py-8 text-sm text-muted-foreground sm:flex-row">
      <BrandMark />
      <nav className="flex gap-5">
        {LINKS.map((l) => (
          <Link key={l.to} to={l.to} className="cursor-pointer hover:text-foreground">
            {l.label}
          </Link>
        ))}
      </nav>
      <p>&copy; {new Date().getFullYear()} GrowthAgents</p>
    </footer>
  );
}
