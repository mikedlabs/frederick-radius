import type { EventStatus } from "@/lib/event-status";

/** A ticket link alone says nothing about remaining seats. This is separate
 * from lifecycle: ticket holders can still attend a sold-out performance. */
export type TicketStatus = "sold_out" | "check_tickets";

type TicketedEvent = {
  ticket_status?: TicketStatus;
  status?: EventStatus;
};

export function isSoldOut(event: TicketedEvent): boolean {
  return event.ticket_status === "sold_out" && (!event.status || event.status === "scheduled");
}
