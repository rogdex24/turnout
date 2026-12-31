import { useQuery } from "@tanstack/react-query";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { useState } from "react";
import { Linking } from "react-native";
import { telemetry } from "@/analytics";
import { apiBaseUrl } from "@/api/baseUrl";
import { openInApp } from "@/api/browser";
import { buildUrl } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { locationAllowed, sameMember } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { passportQuery } from "@/api/passport";
import { analyticsConsent } from "@/api/prefs";
import { useDeps } from "@/providers/AppProviders";
import { useMe } from "@/providers/hooks";
import { askForLocation, shareLocation } from "@/providers/location";
import { type YouTarget, YouView } from "./YouView";

export interface YouScreenProps {
  onOpen: (target: YouTarget) => void;
  onSignOut: () => void;
  /** False while another tab is in front: this one stays mounted, and Near me on Home can change what it says. */
  front?: boolean;
}

/**
 * The You tab on the real account. "Share usage data" is a choice kept on this phone; turning it off stops PostHog and Sentry.
 * Location reads what the phone allows when the tab opens and each time the person comes back from the phone's settings.
 */
export function YouScreen({ onOpen, onSignOut, front = true }: YouScreenProps) {
  const deps = useDeps();
  const { prefs } = deps;
  const me = useMe().data;
  const evenings = useQuery(passportQuery(deps.api)).data?.length ?? 0;
  const [usageData, setUsageData] = useState(() => analyticsConsent(prefs));

  const { data: access, refetch } = useQuery({
    queryKey: queryKeys.locationAccess(),
    queryFn: async () => ({ allowed: await locationAllowed(prefs, nativeLocation), phoneOn: await nativeLocation.enabled() }),
    networkMode: "always",
    subscribed: front,
  });
  const [tapped, setTapped] = useState(false);

  /** On, the row opens the phone's settings, the one place to turn it off. Off, it asks first: iOS has no switch there for an app that never asked. */
  const onLocation = async () => {
    setTapped(true);
    const same = sameMember(prefs);
    const before = (await refetch()).data;
    // This tap is no yes from the next person on the phone.
    if (!same()) return;
    // The phone's own switch is not on this app's settings page, so the screen says where it is.
    if (before?.phoneOn === false) return;
    if (before?.allowed !== true) {
      const asked = await askForLocation(deps, nativeLocation);
      const allowed = (await refetch()).data?.allowed === true;
      if (allowed) void shareLocation(deps, nativeLocation);
      if (allowed || asked === "refused") return;
    }
    await Linking.openSettings();
  };

  const setUsage = (next: boolean) => {
    setUsageData(next);
    telemetry(prefs).setConsent(next);
    deps.localFlags.refresh();
  };

  return (
    <YouView
      firstName={me?.profile.firstName ?? null}
      location={access?.allowed ?? null}
      phoneLocationOff={tapped && access?.phoneOn === false}
      usageData={usageData}
      noticeVersion={me?.consent.noticeVersion ?? NOTICE_VERSION}
      evenings={evenings}
      onOpen={onOpen}
      onLocation={() => void onLocation().catch(() => undefined)}
      onGame={() => void openInApp(buildUrl(apiBaseUrl(), "origin", "/table"))}
      onUsageData={setUsage}
      onSignOut={onSignOut}
    />
  );
}
