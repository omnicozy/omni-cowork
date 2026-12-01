import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, ArrowRight, CheckCircle2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import BrandMark from "@/components/brand-mark.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { SignInButton } from "@/components/ui/signin.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

function InvitePreviewCard({ token }: { token: string }) {
  const navigate = useNavigate();
  const preview = useQuery(api.members.previewInvite, { token });
  const acceptInvite = useMutation(api.members.acceptInvite);
  const [joining, setJoining] = useState(false);

  if (preview === undefined) {
    return <Skeleton className="h-48 w-full max-w-md rounded-xl" />;
  }

  if (preview === null || preview.expired) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" />
          </div>
          <CardTitle className="font-serif text-xl">Invite link unavailable</CardTitle>
          <CardDescription>
            {preview?.expired
              ? "This invite link has expired. Ask a workspace admin for a new one."
              : "This invite link is invalid or has already been used."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <Button asChild variant="outline">
            <Link to="/">Go to home</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const handleAccept = async () => {
    setJoining(true);
    try {
      const workspaceId = await acceptInvite({ token });
      toast.success(`Joined ${preview.workspaceName}!`);
      navigate(`/w/${workspaceId}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not accept invite"));
    } finally {
      setJoining(false);
    }
  };

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="text-center">
        <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          {preview.alreadyMember ? <CheckCircle2 className="size-5" /> : <UserPlus className="size-5" />}
        </div>
        <CardTitle className="font-serif text-2xl">{preview.workspaceName}</CardTitle>
        <CardDescription>
          {preview.alreadyMember ? (
            "You are already a member of this workspace."
          ) : (
            <span className="inline-flex items-center gap-1.5 pt-1">
              You've been invited to join as{" "}
              <Badge variant="secondary" className="capitalize">
                {preview.role}
              </Badge>
            </span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {preview.alreadyMember ? (
          <Button asChild className="w-full">
            <Link to={`/w/${preview.workspaceId}`}>
              Open workspace <ArrowRight className="ml-1.5 size-4" />
            </Link>
          </Button>
        ) : (
          <Button onClick={() => void handleAccept()} disabled={joining} className="w-full cursor-pointer">
            {joining ? <Spinner className="mr-2 size-4" /> : null}
            Accept & Join Workspace
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function InvitePage() {
  const { token = "" } = useParams();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-6">
      <BrandMark />
      <AuthLoading>
        <Skeleton className="h-48 w-full max-w-md rounded-xl" />
      </AuthLoading>
      <Unauthenticated>
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle className="font-serif text-2xl">Workspace Invitation</CardTitle>
            <CardDescription>
              Sign in or create an account to accept your invitation and join the team.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <SignInButton className="w-full" />
          </CardContent>
        </Card>
      </Unauthenticated>
      <Authenticated>
        <InvitePreviewCard token={token} />
      </Authenticated>
    </div>
  );
}
