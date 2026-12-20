import { Suspense } from "react";
import { Header, ShellGrid, SideFrame, Sidebar } from "@/components/shell/Shell";
import AgentPanel from "@/components/agent/AgentPanel";

/** The studio: sidebar, workspace, agent. The landing page at / sits outside it. */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <ShellGrid
      side={
        <Suspense fallback={<SideFrame />}>
          <Sidebar />
        </Suspense>
      }
      head={
        <Suspense fallback={null}>
          <Header />
        </Suspense>
      }
      agent={
        <Suspense fallback={null}>
          <AgentPanel />
        </Suspense>
      }
    >
      {children}
    </ShellGrid>
  );
}
