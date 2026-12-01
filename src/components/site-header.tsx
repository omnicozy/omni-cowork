import { Link } from "react-router-dom";
import { Unauthenticated } from "convex/react";
import { SignInButton } from "@/components/ui/signin.tsx";
import BrandMark from "@/components/brand-mark.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";

export default function SiteHeader() {
  return (
    <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
      <Link to="/" aria-label="Home">
        <BrandMark />
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        <Link to="/pricing" className="cursor-pointer text-muted-foreground hover:text-foreground">
          Pricing
        </Link>
        <ThemeToggle />
        <Unauthenticated>
          <SignInButton size="sm" />
        </Unauthenticated>
      </nav>
    </header>
  );
}
