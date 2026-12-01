import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { Network, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import OrgNode from "./org-node.tsx";
import { describeNode, type NodeInfo, type OrgData } from "../_lib/org.ts";

const NO_MANAGER = "none";

function collectDescendants(id: Id<"orgPlacements">, children: Map<string, NodeInfo[]>): Set<Id<"orgPlacements">> {
  const out = new Set<Id<"orgPlacements">>();
  const stack = [id];
  while (stack.length) {
    for (const c of children.get(stack.pop() ?? "") ?? []) {
      out.add(c.placement._id);
      stack.push(c.placement._id);
    }
  }
  return out;
}

function Branch({ nodes, children, all }: { nodes: NodeInfo[]; children: Map<string, NodeInfo[]>; all: NodeInfo[] }) {
  return (
    <ul className="space-y-2">
      {nodes.map((n) => {
        const kids = children.get(n.placement._id) ?? [];
        return (
          <li key={n.placement._id} className="space-y-2">
            <OrgNode info={n} options={all} descendants={collectDescendants(n.placement._id, children)} />
            {kids.length > 0 && (
              <div className="ml-5 border-l-2 border-border pl-4 md:ml-6 md:pl-6">
                <Branch nodes={kids} children={children} all={all} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AddForm({ data, workspaceId, all }: { data: OrgData; workspaceId: Id<"workspaces">; all: NodeInfo[] }) {
  const place = useMutation(api.org.place);
  const [who, setWho] = useState("");
  const [manager, setManager] = useState(NO_MANAGER);
  const placedIds = new Set(data.placements.map((p) => p.teamMemberId ?? p.agentId));
  const people = data.members.filter((m) => !placedIds.has(m._id));
  const agents = data.agents.filter((a) => !placedIds.has(a._id));

  const handleAdd = async () => {
    const [kind, id] = who.split(":");
    try {
      await place({
        workspaceId,
        teamMemberId: kind === "m" ? (id as Id<"teamMembers">) : undefined,
        agentId: kind === "a" ? (id as Id<"agents">) : undefined,
        parentId: manager === NO_MANAGER ? undefined : (manager as Id<"orgPlacements">),
      });
      setWho("");
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not add to the chart"));
    }
  };

  if (people.length + agents.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3">
      <Select value={who} onValueChange={setWho}>
        <SelectTrigger className="w-52 cursor-pointer" aria-label="Person or agent"><SelectValue placeholder="Add a person or agent" /></SelectTrigger>
        <SelectContent>
          {people.length > 0 && (
            <SelectGroup>
              <SelectLabel>People</SelectLabel>
              {people.map((m) => <SelectItem key={m._id} value={`m:${m._id}`}>{m.name}</SelectItem>)}
            </SelectGroup>
          )}
          {agents.length > 0 && (
            <SelectGroup>
              <SelectLabel>Agents</SelectLabel>
              {agents.map((a) => <SelectItem key={a._id} value={`a:${a._id}`}>{a.name}</SelectItem>)}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>
      <Select value={manager} onValueChange={setManager}>
        <SelectTrigger className="w-48 cursor-pointer" aria-label="Reports to"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_MANAGER}>Top level</SelectItem>
          {all.map((o) => <SelectItem key={o.placement._id} value={o.placement._id}>Reports to {o.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button size="sm" disabled={!who} onClick={handleAdd} className="cursor-pointer">
        <Plus className="size-4" /> Add
      </Button>
    </div>
  );
}

export default function OrgChart() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const data = useQuery(api.org.get, { workspaceId: wsId });

  const { roots, children, all } = useMemo(() => {
    const infos = (data?.placements ?? []).map((p) => describeNode(p, data as OrgData));
    const byParent = new Map<string, NodeInfo[]>();
    const top: NodeInfo[] = [];
    const ids = new Set(infos.map((i) => i.placement._id));
    for (const i of infos) {
      const parent = i.placement.parentId;
      if (parent && ids.has(parent)) byParent.set(parent, [...(byParent.get(parent) ?? []), i]);
      else top.push(i);
    }
    return { roots: top, children: byParent, all: infos };
  }, [data]);

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Organization Chart" />
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-4xl px-4 py-8 md:px-8">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Organization Chart</h1>
          <p className="pt-1 pb-8 text-sm text-muted-foreground">
            Humans and agents in one reporting structure. Set who reports to whom and what each can do.
          </p>
          {data === undefined ? (
            <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : (
            <div className="space-y-4">
              <AddForm data={data} workspaceId={wsId} all={all} />
              {roots.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Network /></EmptyMedia>
                    <EmptyTitle>Your chart is empty</EmptyTitle>
                    <EmptyDescription>
                      Add people from Human Team and your agents, then arrange who reports to whom.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Branch nodes={roots} children={children} all={all} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
