
import AppSidebar from "@/components/app-sidebar";
import ChatPanel from "@/components/chat-panel";

export default function Home() {
  return (
    <div className="flex h-screen overflow-hidden">
      <AppSidebar />
      <ChatPanel />
    </div>
  );
}
