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
    const [flow, setFlow] = useState<
      "signIn" | "signUp" | "reset" | "reset-verification"
    >("signIn");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [resetCode, setResetCode] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    const handleClick = useCallback(
      async (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (isAuthenticated) {
          try {
            setSubmitting(true);
            await signOut();
            if (typeof window !== "undefined" && window.location.pathname.startsWith("/w/")) {
              window.location.assign("/");
            }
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
      if (!trimmedEmail) {
        setFormError("Please enter your email address.");
        return;
      }

      if (flow === "reset") {
        try {
          setSubmitting(true);
          const formData = new FormData();
          formData.set("email", trimmedEmail);
          formData.set("flow", "reset");
          await signIn("password", formData);
          setFlow("reset-verification");
          setPassword("");
          setResetCode("");
          toast.success("Reset code sent! Check your email.");
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Could not send reset email.";
          setFormError(message);
        } finally {
          setSubmitting(false);
        }
        return;
      }

      if (flow === "reset-verification") {
        const trimmedCode = resetCode.trim();
        if (!trimmedCode || password.length < 8) {
          setFormError(
            "Enter the verification code and a new password (at least 8 characters).",
          );
          return;
        }
        try {
          setSubmitting(true);
          const formData = new FormData();
          formData.set("email", trimmedEmail);
          formData.set("code", trimmedCode);
          formData.set("newPassword", password);
          formData.set("flow", "reset-verification");
          await signIn("password", formData);
          setOpen(false);
          setPassword("");
          setResetCode("");
          setFlow("signIn");
          toast.success("Password updated! You are now signed in.");
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : "Invalid or expired code. Please try again.";
          setFormError(message);
        } finally {
          setSubmitting(false);
        }
        return;
      }

      if (!password) {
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
            ? "Account ready! Welcome to OMNI-COWORK."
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
                  ? "Sign in to OMNI-COWORK"
                  : flow === "signUp"
                    ? "Create your account"
                    : flow === "reset"
                      ? "Reset your password"
                      : "Enter reset code"}
              </DialogTitle>
              <DialogDescription>
                {flow === "signIn"
                  ? "Enter your email and password to open your workspaces."
                  : flow === "signUp"
                    ? "Create an account with your email and a new password."
                    : flow === "reset"
                      ? "We'll send a verification code to your email address."
                      : `Enter the code sent to ${email.trim().toLowerCase()} and choose a new password.`}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-4">
              {flow === "signUp" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-name">Name (optional)</Label>
                  <Input
                    id="auth-name"
                    type="text"
                    placeholder="Alex Rivera"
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

              {flow === "reset-verification" && (
                <div className="space-y-1.5">
                  <Label htmlFor="auth-reset-code">Verification Code</Label>
                  <Input
                    id="auth-reset-code"
                    type="text"
                    required
                    placeholder="Enter code from email"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    disabled={submitting}
                    autoComplete="one-time-code"
                  />
                </div>
              )}

              {flow !== "reset" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="auth-password">
                      {flow === "reset-verification" ? "New Password" : "Password"}
                    </Label>
                    {flow === "signIn" && (
                      <button
                        type="button"
                        className="cursor-pointer text-xs text-primary underline-offset-4 hover:underline"
                        onClick={() => {
                          setFlow("reset");
                          setFormError(null);
                        }}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <Input
                    id="auth-password"
                    type="password"
                    required
                    minLength={
                      flow === "signUp" || flow === "reset-verification"
                        ? 8
                        : undefined
                    }
                    placeholder={
                      flow === "signUp" || flow === "reset-verification"
                        ? "At least 8 characters"
                        : "••••••••"
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    autoComplete={
                      flow === "signIn" ? "current-password" : "new-password"
                    }
                  />
                </div>
              )}

              {formError && (
                <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {formError}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 size-4 animate-spin" />}
                {flow === "signIn"
                  ? "Sign In"
                  : flow === "signUp"
                    ? "Create Account"
                    : flow === "reset"
                      ? "Send Reset Code"
                      : "Update Password"}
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
                    {flow === "signUp"
                      ? "Already have a password? "
                      : "Remembered your password? "}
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
            </form>
          </DialogContent>
        </Dialog>
      </>
    );
  },
);

SignInButton.displayName = "SignInButton";
