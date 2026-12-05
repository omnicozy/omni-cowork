import { useEffect, useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowRight, FolderKanban, Plus, Sparkles, Users } from "lucide-react";
import { api } from "@/convex/_generated/api.js";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import BrandMark from "@/components/brand-mark.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";
import CreateWorkspaceForm from "@/components/create-workspace-form.tsx";
import SiteFooter from "@/components/site-footer.tsx";

const FEATURES = [
{
  icon: Users,
  title: "A workforce, not a bot",
  body: "Build specialists with their own role brief, SOPs, web search, and limits."
},
{
  icon: FolderKanban,
  title: "Isolated projects",
  body: "People and agents in dedicated Project Suites with separate docs, memory, and chat threads."
},
{
  icon: Sparkles,
  title: "Chrome Side Panel",
  body: "Bring your company agents onto any web page—draft replies, summarize, and save directly to project docs."
}];


function CompanyEntry() {
  const workspaces = useQuery(api.workspaces.listMine, {});
  const navigate = useNavigate();
  const [addingCompany, setAddingCompany] = useState(false);

  useEffect(() => {
    if (workspaces && workspaces.length === 1) {
      navigate(`/w/${workspaces[0]._id}`, { replace: true });
    }
  }, [workspaces, navigate]);

  if (workspaces === undefined) return <Skeleton className="h-24 w-full" />;

  if (workspaces.length === 1) {
    return (
      <div className="space-y-2 rounded-xl border bg-card p-5">
        <p className="font-serif text-lg font-semibold">
          Opening {workspaces[0].name}...
        </p>
        <p className="text-sm text-muted-foreground">
          Taking you to your dedicated company workspace.
        </p>
      </div>
    );
  }

  if (workspaces.length === 0) {
    return (
      <div className="space-y-4 rounded-xl border bg-card p-5">
        <div className="space-y-1">
          <p className="font-serif text-xl font-semibold">Set up your company</p>
          <p className="text-sm text-muted-foreground">
            Each company gets its own isolated agents, SOPs, projects, and subscription.
          </p>
        </div>
        <CreateWorkspaceForm />
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Your companies
        </p>
        {workspaces.map((w) => (
          <Link
            key={w._id}
            to={`/w/${w._id}`}
            className="flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 text-sm hover:border-primary/50"
          >
            <span className="truncate font-medium">{w.name}</span>
            <ArrowRight className="size-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
      <div className="space-y-3 border-t pt-3">
        <p className="text-xs text-muted-foreground">
          Each company runs with isolated data and its own subscription.
        </p>
        {addingCompany ? (
          <div className="space-y-2">
            <CreateWorkspaceForm onCreated={() => setAddingCompany(false)} />
            <button
              type="button"
              onClick={() => setAddingCompany(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAddingCompany(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <Plus className="size-3.5" />
            Add another company
          </button>
        )}
      </div>
    </div>
  );
}

export default function Index() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
      
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 right-[-10%] size-[520px] rounded-full bg-primary/20 blur-3xl" />
      
      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <BrandMark />
        <div className="flex items-center gap-2">
          <Link to="/pricing" className="cursor-pointer px-2 text-sm text-muted-foreground hover:text-foreground">
            Pricing
          </Link>
          <ThemeToggle />
          <SignInButton size="sm" />
        </div>
      </header>

      <main className="relative mx-auto grid max-w-6xl gap-12 px-6 pb-20 pt-12 lg:grid-cols-[1.2fr_1fr] lg:pt-24">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}>
          
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary">
            Dedicated AI Workforce
          </p>
          <h1 className="pt-4 font-serif text-5xl font-semibold leading-[1.02] tracking-tight text-balance md:text-6xl">
            Hire a team of AI agents that work inside your company.
          </h1>
          <p className="max-w-lg pt-5 text-lg text-muted-foreground">
            Train SOP-backed specialists, run isolated Project Suites, and work side-by-side with your team right inside Chrome.
          </p>
          <div className="grid gap-4 pt-10 sm:grid-cols-3">
            {FEATURES.map((f, i) =>
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 + i * 0.08, ease: "easeOut" }}
              className="space-y-2 border-l-2 border-primary/40 pl-3">
              
                <f.icon className="size-4 text-primary" />
                <p className="text-sm font-semibold">{f.title}</p>
                <p className="text-xs text-muted-foreground">{f.body}</p>
              </motion.div>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.5, ease: "easeOut" }}
          className="lg:pt-10">
          
          <AuthLoading>
            <Skeleton className="h-40 w-full" />
          </AuthLoading>
          <Unauthenticated>
            <div className="space-y-4 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
              <p className="font-serif text-xl font-semibold text-foreground">Get started</p>
              <p className="text-sm text-muted-foreground">
                Sign in to set up your company account and build your first AI specialist.
              </p>
              <SignInButton variant="default" className="w-full" />
            </div>
          </Unauthenticated>
          <Authenticated>
            <CompanyEntry />
          </Authenticated>
        </motion.div>
      </main>
      <SiteFooter />
    </div>);

}