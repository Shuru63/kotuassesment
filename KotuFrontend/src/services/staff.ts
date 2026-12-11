import { apiRequest } from "@/services/http";
import {
  CourierRatesResponse,
  StaffTicketListResponse,
  Ticket,
  TicketStatus,
} from "@/types";

export const staffService = {
  listTickets(
    token: string,
    params: { status?: string; q?: string; page?: number; page_size?: number }
  ) {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.q) search.set("q", params.q);
    search.set("page", String(params.page ?? 1));
    search.set("page_size", String(params.page_size ?? 20));
    return apiRequest<StaffTicketListResponse>(
      `/api/staff/tickets?${search.toString()}`,
      { token }
    );
  },

  transitionTicket(
    token: string,
    ticketId: string | number,
    to: TicketStatus,
    note?: string
  ) {
    return apiRequest<Ticket>(`/api/staff/tickets/${ticketId}/transition`, {
      method: "POST",
      token,
      body: JSON.stringify(note !== undefined ? { to, note } : { to }),
    });
  },

  getCourierRates(token: string, ticketId: string | number) {
    return apiRequest<CourierRatesResponse>(
      `/api/staff/tickets/${ticketId}/courier-rates`,
      { token }
    );
  },

  issueRefund(token: string, ticketId: string | number, idempotencyKey: string) {
    return apiRequest<Ticket>(`/api/staff/tickets/${ticketId}/refund`, {
      method: "POST",
      token,
      headers: { "Idempotency-Key": idempotencyKey },
    });
  },
};
