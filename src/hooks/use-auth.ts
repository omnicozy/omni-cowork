import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api.js";

export function useAuth() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn, signOut } = useAuthActions();
  const currentUser = useQuery(
    api.users.getCurrentUser,
    isAuthenticated ? {} : "skip",
  );

  const user = currentUser
    ? {
        id: currentUser._id,
        profile: {
          email: currentUser.email ?? "",
          name: currentUser.name ?? currentUser.email ?? "",
        },
      }
    : null;

  return {
    user,
    isAuthenticated,
    isLoading,
    signIn,
    signOut,
  };
}
