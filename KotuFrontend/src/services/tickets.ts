import { apiRequest } from "@/services/http";
import { ReturnReason, Ticket } from "@/types";

export interface CreateTicketPayload {
  order_id: number;
  type: "RETURN";
  reason: ReturnReason;
  items: { line_item_id: number; quantity: number }[];
  note?: string;
}

export const ticketService = {
  getMyTickets(token: string) {
    return apiRequest<{ items: Ticket[] }>("/api/me/tickets", { token });
  },

  createTicket(
    token: string,
    payload: CreateTicketPayload,
    idempotencyKey: string
  ) {
    return apiRequest<Ticket>("/api/tickets", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    });
  },

  getTicket(token: string, ticketId: string | number) {
    return apiRequest<Ticket>(`/api/tickets/${ticketId}`, { token });
  },
};
