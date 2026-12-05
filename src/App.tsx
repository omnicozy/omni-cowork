import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DefaultProviders } from "./components/providers/default.tsx";
import Index from "./pages/Index.tsx";
import InvitePage from "./pages/invite/page.tsx";
import HandoffClaimPage from "./pages/handoff/page.tsx";
import NotFound from "./pages/NotFound.tsx";
import WorkspaceLayout from "./pages/workspace/layout.tsx";
import WorkspaceHome from "./pages/workspace/page.tsx";
import AgentPage from "./pages/workspace/agent/page.tsx";
import RoomsPage from "./pages/workspace/rooms/page.tsx";
import RoomPage from "./pages/workspace/rooms/room-detail/page.tsx";
import MeetingPage from "./pages/workspace/meeting/page.tsx";
import LoungePage from "./pages/workspace/lounge/page.tsx";
import CompanySectionPage from "./pages/workspace/company/page.tsx";
import { PersonalSettingsPage } from "./pages/workspace/company/_components/workspace-settings-page.tsx";
import PricingPage from "./pages/pricing/page.tsx";
import PublicRotatorRedirectPage from "./pages/public/wa-rotator-page.tsx";
import PublicLeadFormPage from "./pages/public/lead-form-page.tsx";
import PublicBookingPage from "./pages/public/booking-page.tsx";
import SaasAdminPortal from "./saas/components/admin-portal.tsx";
import { ALL_SECTIONS } from "./lib/company-nav.ts";

export default function App() {
  return (
    <DefaultProviders>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="/handoff/:token" element={<HandoffClaimPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/wa/:slug" element={<PublicRotatorRedirectPage />} />
          <Route path="/f/:slug" element={<PublicLeadFormPage />} />
          <Route path="/book/:slug" element={<PublicBookingPage />} />
          <Route path="/admin" element={<SaasAdminPortal />} />
          <Route path="/w/:workspaceId" element={<WorkspaceLayout />}>
            <Route index element={<WorkspaceHome />} />
            <Route path="rooms" element={<RoomsPage />} />
            <Route path="rooms/:roomId" element={<RoomPage />} />
            <Route path="rooms/:roomId/agents/:agentId" element={<AgentPage />} />
            <Route path="rooms/:roomId/agents/:agentId/:section" element={<AgentPage />} />
            <Route path="meeting" element={<MeetingPage />} />
            <Route path="lounge" element={<LoungePage />} />
            <Route path="account" element={<PersonalSettingsPage />} />
            {ALL_SECTIONS.map((s) => (
              <Route key={s.slug} path={s.slug} element={<CompanySectionPage slug={s.slug} />} />
            ))}
            <Route path="rules" element={<Navigate replace to="../sops?tab=rules" />} />
            <Route path="agents/:agentId" element={<AgentPage />} />
            <Route path="agents/:agentId/:section" element={<AgentPage />} />
          </Route>
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </DefaultProviders>
  );
}
