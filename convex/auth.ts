import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import type { GenericActionCtx } from "convex/server";
import type { DataModel } from "./_generated/dataModel";
import { internal } from "./_generated/api";

const sendResetEmail = async (
  params: { identifier: string; token: string },
  ctx?: GenericActionCtx<DataModel>,
) => {
  const { identifier: email, token } = params;
  const apiKey = ctx
    ? await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
        key: "RESEND_API_KEY",
      })
    : process.env.RESEND_API_KEY?.trim() ?? null;
  if (!apiKey) {
    throw new Error(
      "Password reset email is not configured yet (add RESEND_API_KEY in /admin -> Platform Config).",
    );
  }
  const fromAddress =
    (ctx
      ? await ctx.runQuery(internal.saas.secrets.getResolvedSecret, {
          key: "MAIL_FROM_ADDRESS",
        })
      : process.env.MAIL_FROM_ADDRESS?.trim() ?? null) ||
    "OMNI-COWORK <noreply@growthteam.id>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [email],
      subject: "Reset your OMNI-COWORK password",
      text: `Your OMNI-COWORK password reset code is: ${token}\n\nEnter this code in the Sign In dialog to set a new password. It expires in 1 hour.`,
      html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;">
          <h2 style="margin:0 0 12px;">Reset your OMNI-COWORK password</h2>
          <p style="color:#444;margin:0 0 16px;">Enter this verification code to set a new password (valid for 1 hour):</p>
          <div style="font-size:28px;font-weight:700;letter-spacing:4px;padding:14px 18px;background:#f4f4f5;border-radius:8px;display:inline-block;">${token}</div>
          <p style="color:#777;font-size:12px;margin:18px 0 0;">If you didn't request this, you can safely ignore this email.</p>
        </div>`,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Could not send reset email (Resend ${res.status}): ${detail.slice(0, 200)}`,
    );
  }
};

const ResendPasswordReset = Email({
  id: "resend-password-reset",
  sendVerificationRequest: sendResetEmail as unknown as Parameters<
    typeof Email
  >[0]["sendVerificationRequest"],
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      reset: ResendPasswordReset,
      profile(params) {
        const email =
          typeof params.email === "string"
            ? params.email.trim().toLowerCase()
            : "";
        const result: Record<string, string> & { email: string } = { email };
        if (typeof params.name === "string" && params.name.trim()) {
          result.name = params.name.trim();
        }
        return result;
      },
    }),
  ],
  callbacks: {
    async createOrUpdateUser(ctx, args) {
      if (args.existingUserId) {
        return args.existingUserId;
      }
      const email =
        typeof args.profile.email === "string"
          ? args.profile.email.trim().toLowerCase()
          : undefined;
      return await ctx.db.insert("users", {
        email,
        name:
          typeof args.profile.name === "string" ? args.profile.name : undefined,
      });
    },
  },
});
