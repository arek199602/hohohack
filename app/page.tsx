import { Chat } from "@/components/chat";
import { agentLabel } from "@/lib/agent";

export default function HomePage() {
  return <Chat model={agentLabel()} />;
}
