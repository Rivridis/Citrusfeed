import { BottomNav } from "./BottomNav";
import { LeftSidebar } from "./LeftSidebar";
import { RightSidebar } from "./RightSidebar";
import { TopBar } from "./TopBar";

export function AppShell({
  children,
  rightSidebar,
  mobileTitle,
  hideRightSidebar = false,
}: {
  children: React.ReactNode;
  rightSidebar?: React.ReactNode;
  mobileTitle?: string;
  hideRightSidebar?: boolean;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TopBar customTitle={mobileTitle} />
      <div className="flex flex-1 min-w-0">
        <LeftSidebar />
        <div className="flex-1 min-w-0 flex justify-center lg:px-6 lg:py-4 pb-20 lg:pb-8">
          <div className="w-full max-w-[1090px] flex gap-6 justify-center">
            <main className="w-full max-w-[740px] min-w-0">{children}</main>
            {!hideRightSidebar && <RightSidebar>{rightSidebar}</RightSidebar>}
          </div>
        </div>
      </div>
      <BottomNav />
    </div>
  );
}
