import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import {hasBetterAuthOwnerSession} from "../../../lib/nimo-auth";
import {hasLegacyOwnerSession} from "../../../lib/world-owner-session";
import SettingsControls from "./settings-controls";
import "../world.css";

export default async function WorldSettings() {
  const request = {cookies: await cookies()};
  const [passwordSession, legacySession] = await Promise.all([
    hasBetterAuthOwnerSession(request),
    hasLegacyOwnerSession(request),
  ]);
  if (!passwordSession && !legacySession) redirect("/login");
  return <SettingsControls passwordSession={passwordSession} />;
}
