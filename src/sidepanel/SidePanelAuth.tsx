import { useState } from "react";
import { Loader2, LogIn } from "lucide-react";
import { useAuthActions } from "@convex-dev/auth/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";

export function BrandMark() {
  return (
    <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-blue-600 shadow-xs">
      <div className="size-2 rounded-full bg-white" />
    </div>
  );
}

export function SidePanelAuth() {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError("Enter both your email and password.");
      return;
    }
    if (flow === "signUp" && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    try {
      setSubmitting(true);
      const formData = new FormData();
      formData.set("email", trimmedEmail);
      formData.set("password", password);
      formData.set("flow", flow);
      if (flow === "signUp" && name.trim()) {
        formData.set("name", name.trim());
      }
      await signIn("password", formData);
      toast.success("Signed in to GrowthAgents");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not sign in";
      setError(
        msg.toLowerCase().includes("invalid") || msg.toLowerCase().includes("secret")
          ? "Invalid email or password. Double-check your GrowthAgents credentials."
          : msg,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-screen flex-col items-center justify-center bg-background px-5 text-foreground">
      <div className="w-full max-w-xs space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex items-center gap-2">
            <BrandMark />
            <span className="text-base font-semibold tracking-tight">GrowthAgents</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Sign in to bring your AI workforce into Chrome.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
          {flow === "signUp" && (
            <div className="space-y-1">
              <Label htmlFor="sp-name" className="text-xs">
                Name (optional)
              </Label>
              <Input
                id="sp-name"
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                className="h-9 text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="sp-email" className="text-xs">
              Email
            </Label>
            <Input
              id="sp-email"
              type="email"
              required
              placeholder="admin@polarisconsulting.co.id"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              className="h-9 text-sm"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="sp-password" className="text-xs">
              Password
            </Label>
            <Input
              id="sp-password"
              type="password"
              required
              minLength={flow === "signUp" ? 8 : undefined}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              className="h-9 text-sm"
            />
          </div>

          {error && (
            <p className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" className="h-9 w-full text-sm" disabled={submitting}>
            {submitting ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <LogIn className="mr-1.5 size-3.5" />}
            {flow === "signIn" ? "Sign In" : "Create Account"}
          </Button>

          <div className="pt-1 text-center text-[11px] text-muted-foreground">
            {flow === "signIn" ? (
              <>
                Need to set a password?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setFlow("signUp");
                    setError(null);
                  }}
                  className="cursor-pointer font-medium text-primary hover:underline"
                >
                  Create Account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setFlow("signIn");
                    setError(null);
                  }}
                  className="cursor-pointer font-medium text-primary hover:underline"
                >
                  Sign In
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
