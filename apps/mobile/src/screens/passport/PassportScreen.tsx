import { useMutation, useQuery } from "@tanstack/react-query";
import type { PassportStamp } from "@turnout/contract/app/reviews";
import { useEffect, useState, useSyncExternalStore } from "react";
import { telemetry } from "@/analytics";
import { passportQuery, removeStampMutation } from "@/api/passport";
import { resumeReads } from "@/api/queryClient";
import { isApiError, pendingRead } from "@/model/apiError";
import { useDeps } from "@/providers/AppProviders";
import { useHeldError } from "@/providers/useHeldError";
import { moments } from "@/ui/moments";
import { PassportView } from "./PassportView";
import { StampSheet } from "./StampSheet";

export interface PassportScreenProps {
  onBack: () => void;
  onOpenEvent: (id: string) => void;
  onSeeEvents: () => void;
}

/** The passport on live data: every evening we hold for this person, and a way to take each one out. */
export function PassportScreen({ onBack, onOpenEvent, onSeeEvents }: PassportScreenProps) {
  const { api, queryClient, connectivity, prefs } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const query = useQuery(passportQuery(api));
  const remove = useMutation(removeStampMutation(api, queryClient));
  const [open, setOpen] = useState<PassportStamp | null>(null);
  useEffect(() => telemetry(prefs).track("passport_opened", {}), [prefs]);

  return (
    <>
      <PassportView
        state={useHeldError(query.data ? { status: "ready" as const, stamps: query.data } : pendingRead(query))}
        offline={offline}
        onBack={onBack}
        onOpenStamp={setOpen}
        onSeeEvents={onSeeEvents}
        onRetry={() => {
          resumeReads();
          void query.refetch();
        }}
      />
      {open ? (
        <StampSheet
          stamp={open}
          onOpenEvent={onOpenEvent}
          onRemove={() =>
            remove.mutateAsync(open.eventId).then(
              () => {
                telemetry(prefs).track("stamp_removed", {});
                return "removed" as const;
              },
              (error) => {
                moments.error();
                return isApiError(error) && error.code === "forbidden" ? ("refused" as const) : ("failed" as const);
              },
            )
          }
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
