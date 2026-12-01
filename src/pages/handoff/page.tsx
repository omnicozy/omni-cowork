import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CheckCircle2, FileText, FlaskConical, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useAuth } from "@/hooks/use-auth.ts";
import { getErrorMessage } from "@/lib/errors.ts";

export default function HandoffClaimPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, isLoading: authLoading, signinRedirect } = useAuth();
  const handoff = useQuery(api.handoffs.getHandoffByToken, token ? { token } : "skip");
  const workspaces = useQuery(
    api.handoffs.listTargetWorkspaces,
    isAuthenticated ? {} : "skip",
  );
  const claimHandoff = useMutation(api.handoffs.claimHandoff);

  const [selectedWs, setSelectedWs] = useState<string>("");
  const [claiming, setClaiming] = useState(false);

  const handleClaim = async () => {
    if (!token || !selectedWs) return;
    setClaiming(true);
    try {
      const res = await claimHandoff({
        token,
        targetWorkspaceId: selectedWs as Id<"workspaces">,
      });
      toast.success(
        res.updated ? "Agent updated in your workspace!" : "Agent installed in your workspace!",
      );
      navigate(`/w/${selectedWs}/agents/${res.agentId}/instructions`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not claim agent handoff"));
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="flex items-center gap-2 text-primary">
            <Rocket className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              GrowthAgents Handoff
            </span>
          </div>
          {handoff === undefined ? (
            <Skeleton className="mt-2 h-7 w-48" />
          ) : handoff === null ? (
            <>
              <CardTitle>Handoff link not found</CardTitle>
              <CardDescription>This link is invalid or has expired.</CardDescription>
            </>
          ) : (
            <>
              <CardTitle className="flex items-center gap-2 pt-1">
                {handoff.agentName}
                <Badge variant="secondary">v{handoff.version}</Badge>
              </CardTitle>
              <CardDescription>
                {handoff.description || "Ready to install into your GrowthAgents workspace."}
              </CardDescription>
            </>
          )}
        </CardHeader>

        {handoff && (
          <CardContent className="space-y-5">
            <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-4">
              <div className="flex items-center gap-1.5 rounded-md border p-2">
                <Sparkles className="size-3.5 text-primary" />
                <span>{handoff.skillsCount} skills</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-md border p-2">
                <ShieldCheck className="size-3.5 text-primary" />
                <span>{handoff.guardrailsCount} rules</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-md border p-2">
                <FileText className="size-3.5 text-primary" />
                <span>{handoff.docCount} docs</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-md border p-2">
                <FlaskConical className="size-3.5 text-primary" />
                <span>{handoff.evalCount} evals</span>
              </div>
            </div>

            {handoff.claimedAt ? (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-500" />
                This handoff link has already been claimed.
              </div>
            ) : authLoading ? (
              <Skeleton className="h-10 w-full" />
            ) : !isAuthenticated ? (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Sign in to install this agent into your company&apos;s GrowthAgents workspace.
                </p>
                <Button onClick={() => void signinRedirect()} className="w-full">
                  Sign in to Install Agent
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <Select value={selectedWs} onValueChange={setSelectedWs}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select destination workspace…" />
                  </SelectTrigger>
                  <SelectContent>
                    {(workspaces ?? []).map((ws) => (
                      <SelectItem key={ws._id} value={ws._id}>
                        {ws.name} ({ws.role})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  disabled={!selectedWs || claiming}
                  onClick={() => void handleClaim()}
                  className="w-full"
                >
                  {claiming ? "Installing…" : "Install Agent in Workspace"}
                </Button>
              </div>
            )}

            <div className="pt-1 text-center">
              <Link to="/" className="text-xs text-muted-foreground hover:underline">
                Back to GrowthAgents
              </Link>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
