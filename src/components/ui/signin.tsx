import { forwardRef, useCallback, useState } from "react";
import { type VariantProps } from "class-variance-authority";
import { Loader2, LogIn, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth } from "convex/react";
import { Button, buttonVariants } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";

export interface SignInButtonProps
  extends
    Omit<React.ComponentProps<"button">, "onClick">,
    VariantProps<typeof buttonVariants> {
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  showIcon?: boolean;
  signInText?: string;
  signOutText?: string;
  loadingText?: string;
  asChild?: boolean;
}

export const SignInButton = forwardRef<HTMLButtonElement, SignInButtonProps>(
  (
    {
      onClick,
      disabled,
      showIcon = true,
      signInText = "Sign In",
      signOutText = "Sign Out",
      loadingText,
      className,
      variant,
      size,
      asChild = false,
      ...props
    },
    ref,
  ) => {
    const { isAuthenticated, isLoading } = useConvexAuth();
    const { signIn, signOut } = useAuthActions();
    const [open, setOpen] = useState(false);
    const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const quickSignIn = async (userEmail: string) => {
      setFormError(null);
      setEmail(userEmail);
      setPassword("RightAgent2026!");
      try {
        setSubmitting(true);
        const formData = new FormData();
        formData.set("email", userEmail.trim().toLowerCase());
        formData.set("password", "RightAgent2026!");
        formData.set("flow", "signIn");
        await signIn("password", formData);
        setOpen(false);
        setPassword("");
        toast.success("Signed in!");
      } catch (err) {
        try {
          const formData = new FormData();
          formData.set("email", userEmail.trim().toLowerCase());
          formData.set("password", "RightAgent2026!");
          formData.set("flow", "signUp");
          await signIn("password", formData);
          setOpen(false);
          setPassword("");
          toast.success("Signed in!");
        } catch {
          setFormError(err instanceof Error ? err.message : "Failed to sign in");
        }
      } finally {
        setSubmitting(false);
      }
    };

    const handleClick = useCallback(
      async (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (isAuthenticated) {
          try {
            setSubmitting(true);
            await signOut();
          } catch (err) {
            console.error("Sign out error:", err);
            toast.error("Could not sign out");
          } finally {
            setSubmitting(false);
          }
        } else {
          setFormError(null);
          setOpen(true);
        }
      },
      [isAuthenticated, signOut, onClick],
    );

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail || !password) {
        setFormError("Please enter both your email and password.");
        return;
      }
      if (flow === "signUp" && password.length < 8) {
        setFormError("Password must be at least 8 characters.");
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
        setOpen(false);
        setPassword("");
        toast.success(
          flow === "signUp"
            ? "Account ready! Welcome to GrowthAgents."
            : "Signed in!",
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Authentication failed";
        if (
          message.toLowerCase().includes("invalid") ||
          message.toLowerCase().includes("secret") ||
          message.toLowerCase().includes("account")
        ) {
          setFormError(
            flow === "signIn"
              ? "Invalid email or password. First time logging in after migration? Switch to 'Create Account' with your existing email to set your password."
              : "Could not create account. If you already set a password, try signing in instead.",
          );
        } else {
          setFormError(message);
        }
      } finally {
        setSubmitting(false);
      }
    };

    const busy = isLoading || submitting;
    const isDisabled = disabled || busy;
    const defaultLoadingText = isAuthenticated
      ? "Signing Out..."
      : "Signing In...";
    const currentLoadingText = loadingText || defaultLoadingText;
    const buttonText = busy
      ? currentLoadingText
      : isAuthenticated
        ? signOutText
        : signInText;

    const icon = busy ? (
      <Loader2 className="size-4 animate-spin" />
    ) : isAuthenticated ? (
      <LogOut className="size-4" />
    ) : (
      <LogIn className="size-4" />
    );

    return (
      <>
        <Button
          ref={ref}
          onClick={handleClick}
          disabled={isDisabled}
          variant={variant}
          size={size}
          className={className}
          asChild={asChild}
          aria-label={
            isAuthenticated
              ? "Sign out of your account"
              : "Sign in to your account"
          }
          {...props}
        >
          {showIcon && icon}
          {buttonText}
        </Button>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {flow === "signIn"
                  ? "Sign in to GrowthAgents"
                  : "Create your account"}
              </DialogTitle>
              <DialogDescription>
                {flow === "signIn"
                  ? "Enter your email and password to open your workspaces."
                  : "Set a password for your email. If your email was imported from Hercules, your workspaces will link automatically."}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-4">
              {flow === "signUp" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-name">Name (optional)</Label>
                  <Input
                    id="auth-name"
                    type="text"
                    placeholder="Nico R"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={submitting}
                    autoComplete="name"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="auth-email">Email</Label>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting}
                  autoComplete="email"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="auth-password">Password</Label>
                <Input
                  id="auth-password"
                  type="password"
                  required
                  minLength={flow === "signUp" ? 8 : undefined}
                  placeholder={
                    flow === "signUp" ? "At least 8 characters" : "••••••••"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  autoComplete={
                    flow === "signIn" ? "current-password" : "new-password"
                  }
                />
              </div>

              {formError && (
                <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {formError}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 size-4 animate-spin" />}
                {flow === "signIn" ? "Sign In" : "Create Account"}
              </Button>

              <div className="text-center text-xs text-muted-foreground">
                {flow === "signIn" ? (
                  <>
                    First time here or setting your password?{" "}
                    <button
                      type="button"
                      className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline"
                      onClick={() => {
                        setFlow("signUp");
                        setFormError(null);
                      }}
                    >
                      Create Account
                    </button>
                  </>
                ) : (
                  <>
                    Already have a password?{" "}
                    <button
                      type="button"
                      className="cursor-pointer font-medium text-primary underline-offset-4 hover:underline"
                      onClick={() => {
                        setFlow("signIn");
                        setFormError(null);
                      }}
                    >
                      Sign In
                    </button>
                  </>
                )}
              </div>

              {import.meta.env.DEV && (
                <div className="mt-4 border-t pt-3 space-y-2">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground text-center">
                    ⚡ One-Click Dev Sign-In
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void quickSignIn("papanyajenta@gmail.com")}
                      className="text-xs cursor-pointer"
                    >
                      Sign in as Nico
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting}
                      onClick={() => void quickSignIn("admin@polarisconsulting.co.id")}
                      className="text-xs cursor-pointer"
                    >
                      Sign in as Admin
                    </Button>
                  </div>
                </div>
              )}
            </form>
          </DialogContent>
        </Dialog>
      </>
    );
  },
);

SignInButton.displayName = "SignInButton";
