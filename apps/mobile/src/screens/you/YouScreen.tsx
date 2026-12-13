import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { useState } from "react";
import { telemetry } from "@/analytics";
import { analyticsConsent } from "@/api/prefs";
import { useDeps } from "@/providers/AppProviders";
import { useMe } from "@/providers/hooks";
import { type YouTarget, YouView } from "./YouView";

/** The You tab on the real account. "Share usage data" is a choice kept on this phone; turning it off stops PostHog and Sentry at once. */
export function YouScreen({ onOpen, onSignOut }: { onOpen: (target: YouTarget) => void; onSignOut: () => void }) {
  const { prefs } = useDeps();
  const me = useMe().data;
  const [usageData, setUsageData] = useState(() => analyticsConsent(prefs));

  const setUsage = (next: boolean) => {
    setUsageData(next);
    telemetry(prefs).setConsent(next);
  };

  return (
    <YouView
      firstName={me?.profile.firstName ?? null}
      usageData={usageData}
      noticeVersion={me?.consent.noticeVersion ?? NOTICE_VERSION}
      onOpen={onOpen}
      onUsageData={setUsage}
      onSignOut={onSignOut}
    />
  );
}
