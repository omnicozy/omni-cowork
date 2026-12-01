import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";

export type OrgData = {
  placements: Doc<"orgPlacements">[];
  members: { _id: Id<"teamMembers">; name: string; title: string }[];
  agents: { _id: Id<"agents">; name: string; color: string; description: string }[];
};

export type NodeInfo = { placement: Doc<"orgPlacements">; name: string; subtitle: string; color?: string };

export function describeNode(placement: Doc<"orgPlacements">, data: OrgData): NodeInfo {
  if (placement.agentId) {
    const a = data.agents.find((x) => x._id === placement.agentId);
    return { placement, name: a?.name ?? "Removed agent", subtitle: a?.description || "AI agent", color: a?.color };
  }
  const m = data.members.find((x) => x._id === placement.teamMemberId);
  return { placement, name: m?.name ?? "Removed person", subtitle: m?.title ?? "" };
}
