import {
  ApiErrorEnvelope,
  CourierRatesResponse,
  Order,
  ReturnReason,
  StaffRole,
  StaffTicketListResponse,
  Ticket,
  TicketStatus,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface AuthSession {
  token: string;
  mode: "CUSTOMER" | "STAFF";
  role?: StaffRole;
  label?: string;
}

const SESSION_KEY = "kotu_returndesk_session";

export function getStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.token ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredSession(session: AuthSession): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SESSION_KEY);
}

export function createUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has("Content-Type") && rest.body) {
    reqHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    reqHeaders.set("Authorization", `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers: reqHeaders,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach ReturnDesk server. Check your connection.");
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errEnv = data as ApiErrorEnvelope | null;
    const code = errEnv?.error?.code || "HTTP_ERROR";
    const message = errEnv?.error?.message || `Request failed (${res.status})`;
    if (res.status === 401 && code === "UNAUTHENTICATED") {
      clearStoredSession();
    }
    throw new ApiError(res.status, code, message);
  }

  return data as T;
}

export const api = {
  requestOtp(phone: string) {
    return request<{ sent: boolean }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
  },
  verifyOtp(phone: string, otp: string) {
    return request<{ token: string }>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone, otp }),
    });
  },
  staffLogin(email: string, password: string) {
    return request<{ token: string; role: StaffRole }>("/api/auth/staff/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  getMyOrders(token: string) {
    return request<{ orders: Order[] }>("/api/me/orders", { token });
  },
  getMyTickets(token: string) {
    return request<{ items: Ticket[] }>("/api/me/tickets", { token });
  },
  createTicket(
    token: string,
    payload: {
      order_id: number;
      type: "RETURN";
      reason: ReturnReason;
      items: { line_item_id: number; quantity: number }[];
      note?: string;
    },
    idempotencyKey: string
  ) {
    return request<Ticket>("/api/tickets", {
      method: "POST",
      token,
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    });
  },
  getTicket(token: string, ticketId: string | number) {
    return request<Ticket>(`/api/tickets/${ticketId}`, { token });
  },
  listStaffTickets(
    token: string,
    params: { status?: string; q?: string; page?: number; page_size?: number }
  ) {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.q) search.set("q", params.q);
    search.set("page", String(params.page ?? 1));
    search.set("page_size", String(params.page_size ?? 20));
    return request<StaffTicketListResponse>(`/api/staff/tickets?${search.toString()}`, {
      token,
    });
  },
  transitionTicket(
    token: string,
    ticketId: string | number,
    to: TicketStatus,
    note?: string
  ) {
    return request<Ticket>(`/api/staff/tickets/${ticketId}/transition`, {
      method: "POST",
      token,
      body: JSON.stringify(note !== undefined ? { to, note } : { to }),
    });
  },
  getCourierRates(token: string, ticketId: string | number) {
    return request<CourierRatesResponse>(`/api/staff/tickets/${ticketId}/courier-rates`, {
      token,
    });
  },
  issueRefund(token: string, ticketId: string | number, idempotencyKey: string) {
    return request<Ticket>(`/api/staff/tickets/${ticketId}/refund`, {
      method: "POST",
      token,
      headers: { "Idempotency-Key": idempotencyKey },
    });
  },
};
