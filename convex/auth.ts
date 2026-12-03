import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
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
      if (email) {
        // Automatically link existing imported users by email so they keep their workspaces
        const recentUsers = await ctx.db.query("users").take(500);
        const matched =
          recentUsers.find((u) => u.email === email) ??
          recentUsers.find(
            (u) =>
              typeof u.email === "string" &&
              u.email.trim().toLowerCase() === email,
          );
        if (matched) {
          return matched._id;
        }
      }
      return await ctx.db.insert("users", {
        email,
        name:
          typeof args.profile.name === "string" ? args.profile.name : undefined,
      });
    },
  },
});
