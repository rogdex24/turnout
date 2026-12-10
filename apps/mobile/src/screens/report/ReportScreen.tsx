import { useMutation, useQuery } from "@tanstack/react-query";
import { type CreateReportResponse, createReportRequestSchema, REPORT_MAX_CHARS } from "@turnout/contract/app/reports";
import { useSyncExternalStore } from "react";
import { Linking } from "react-native";
import { afterQuery } from "@/api/feedback";
import { isRevealed } from "@/api/groups";
import { type Replayable, replayable } from "@/api/mutations";
import { type ReportVariables, reportMutationKey } from "@/api/reports";
import { report as copy } from "@/copy/report";
import { pendingRead } from "@/model/apiError";
import { reportBody } from "@/model/report";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { type ReportPerson, ReportView, type ReportViewState } from "./ReportView";

const EMERGENCY_URL = "tel:112";

export interface ReportScreenProps {
  groupId: string;
  /** Who the report starts on: the person whose card or message the person came from. */
  memberRef?: string;
  /** Set when the report is about one message. */
  messageId?: string;
  onBack: () => void;
  onDone: () => void;
}

/**
 * A message report uses the sender and message refs from the thread. A person report reads the memory-only group for its picker.
 * A form that is open when the signal goes can still be sent. The report is saved and goes when the phone is back online.
 */
export function ReportScreen({ groupId, memberRef, messageId, onBack, onDone }: ReportScreenProps) {
  const api = useApi();
  const { connectivity } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  // The faces are read from the memory-only after-show query, never from the meet card's copy on disk.
  const group = useQuery({ ...afterQuery(api, groupId), enabled: messageId === undefined });

  // The send function is registered by key (registerReport), so a report saved offline is sent after a restart.
  const report = useMutation<CreateReportResponse, Error, Replayable<ReportVariables>>({ mutationKey: reportMutationKey });

  let state: ReportViewState;
  if (report.isSuccess) {
    state = { status: "sent" };
  } else if (report.isPaused) {
    state = { status: "queued" };
  } else if (messageId !== undefined) {
    state = { status: "form", people: [], initialMemberRef: memberRef ?? null, aboutMessage: true };
  } else if (group.data === undefined) {
    state = pendingRead(group);
  } else if (!isRevealed(group.data)) {
    state = { status: "error", kind: "other" };
  } else {
    const people: ReportPerson[] = [
      ...group.data.members
        .filter((member) => !member.isYou)
        .map(({ memberRef: ref, firstName, photoUrl }) => ({ memberRef: ref, firstName, photoUrl, memoryCacheKey: `${groupId}:${ref}` })),
      // People who left after the reveal can still be reported; the server sends no photo for them.
      ...(group.data.leftMembers ?? []).map(({ memberRef: ref, firstName }) => ({
        memberRef: ref,
        firstName,
        photoUrl: null,
        memoryCacheKey: `${groupId}:${ref}`,
      })),
    ];
    const known = people.some((person) => person.memberRef === memberRef);
    state = {
      status: "form",
      people,
      initialMemberRef: known ? (memberRef ?? null) : null,
      aboutMessage: false,
    };
  }

  return (
    <ReportView
      state={state}
      offline={offline}
      sending={report.isPending && !report.isPaused}
      failed={report.isError}
      onBack={onBack}
      onRetry={() => void group.refetch()}
      onCall={() => void Linking.openURL(EMERGENCY_URL).catch(() => undefined)}
      onSubmit={({ memberRef: about, reasonLabel, details }) => {
        const variables = replayable({
          groupId,
          memberRef: about,
          ...(messageId !== undefined ? { messageId } : {}),
          body: reportBody(reasonLabel, details),
        });
        // The contract's own check runs first, so a report it would refuse is not saved to be replayed and refused again.
        if (!createReportRequestSchema.safeParse({ ...variables.payload, clientId: variables.clientId }).success) {
          return copy.invalid(REPORT_MAX_CHARS);
        }
        report.mutate(variables);
        return null;
      }}
      onDone={onDone}
    />
  );
}
