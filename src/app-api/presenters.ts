import type { FileLink } from "@turnout/contract/app/me";
import type { Plan } from "@turnout/contract/app/plans";
import { addMinutes } from "../social/dates.js";
import { getGroup, groupSize } from "../social/groups.js";
import { revealAt } from "../social/model/schedule.js";
import { type PlanRow, planLockAt } from "../social/plans.js";
import { latestTicket, type TicketRow } from "../social/tickets.js";
import type { AppContext } from "./context.js";

/** A signed link to a stored file, good for the file-link time (5 minutes). */
export function fileLink(app: AppContext, key: string, now: Date): FileLink {
  return { url: app.store.linkFor(key), expiresAt: addMinutes(now, app.config.tunables.fileLinkMinutes).toISOString() };
}

interface PlanParts {
  ticket: { status: TicketRow["status"]; reject_reason: TicketRow["reject_reason"] } | null;
  group: { id: string; state: string; starts_at: string; size: number } | null;
}

/**
 * A plan as the app sees it. The group part is only the state, the size and when the reveal comes: never a co-member. The ticket
 * part is only its state and the reason: never the file, its key or a link to it.
 */
export function planView(app: AppContext, plan: PlanRow): Plan {
  const ticket = latestTicket(app.db, plan.id);
  const group = plan.group_id === null ? null : getGroup(app.db, plan.group_id);
  return toPlan(app, plan, { ticket, group: group === null ? null : { ...group, size: groupSize(app.db, group.id) } });
}

/** `planView` for a list, with the tickets and groups read in two queries instead of three per plan. */
export function planViews(app: AppContext, plans: PlanRow[]): Plan[] {
  if (plans.length === 0) return [];
  const planIds = plans.map((p) => p.id);
  const marks = planIds.map(() => "?").join(", ");
  const tickets = new Map(
    (
      app.db
        .query(
          `SELECT t.plan_id, t.status, t.reject_reason FROM ticket_proof t
           WHERE t.plan_id IN (${marks})
             AND t.id = (SELECT id FROM ticket_proof l WHERE l.plan_id = t.plan_id ORDER BY uploaded_at DESC, id DESC LIMIT 1)`,
        )
        .all(...planIds) as (NonNullable<PlanParts["ticket"]> & { plan_id: string })[]
    ).map((row) => [row.plan_id, row]),
  );
  const groupIds = [...new Set(plans.flatMap((p) => (p.group_id === null ? [] : [p.group_id])))];
  const groups = new Map(
    groupIds.length === 0
      ? []
      : (
          app.db
            .query(
              `SELECT g.id, g.state, g.starts_at,
                      (SELECT COUNT(*) FROM group_member m WHERE m.group_id = g.id AND m.left_at IS NULL) AS size
               FROM show_group g WHERE g.id IN (${groupIds.map(() => "?").join(", ")})`,
            )
            .all(...groupIds) as NonNullable<PlanParts["group"]>[]
        ).map((row) => [row.id, row]),
  );
  return plans.map((plan) =>
    toPlan(app, plan, {
      ticket: tickets.get(plan.id) ?? null,
      group: plan.group_id === null ? null : (groups.get(plan.group_id) ?? null),
    }),
  );
}

function toPlan(app: AppContext, plan: PlanRow, { ticket, group }: PlanParts): Plan {
  const t = app.config.tunables;
  const open =
    group !== null && (group.state === "confirmed" || group.state === "locked" || group.state === "live" || group.state === "done");
  return {
    id: plan.id,
    eventId: plan.event_id,
    state: plan.state,
    reason: plan.reason,
    groupType: plan.group_type,
    show: { title: plan.show_title, startsAt: plan.show_starts_at, venueName: plan.venue_name },
    ticket: ticket === null ? null : { state: ticket.status, rejectReason: ticket.reject_reason },
    joinUntil: planLockAt(plan, t),
    group: open
      ? {
          id: group.id,
          state: group.state as "confirmed" | "locked" | "live" | "done",
          size: group.size,
          revealAt: revealAt(group.starts_at, t),
        }
      : null,
    createdAt: plan.created_at,
  };
}
