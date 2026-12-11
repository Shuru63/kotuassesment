export type StaffRole = "SUPPORT" | "WAREHOUSE" | "ADMIN";

export type TicketStatus =
  | "LODGED"
  | "WAREHOUSE_PENDING"
  | "TO_BE_REFUNDED"
  | "CLOSED"
  | "REJECTED";

export type ReturnReason = "WRONG_SIZE" | "DEFECTIVE" | "QUALITY_ISSUE" | "OTHER";

export interface AuthSession {
  token: string;
  mode: "CUSTOMER" | "STAFF";
  role?: StaffRole;
  label?: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}

export interface ShippingAddress {
  province_code: string;
  city?: string | null;
  zip: string;
}

export interface OrderLine {
  line_item_id: number;
  sku: string;
  title: string;
  product_type?: string;
  quantity: number;
  price_paise?: number;
  total_discount_paise?: number;
  returnable_quantity: number;
  eligible: boolean;
  ineligible_reason: "NOT_DELIVERED" | "OUTSIDE_RETURN_WINDOW" | "FULLY_RETURNED" | null;
}

export interface Order {
  order_id: number;
  name: string;
  created_at?: string;
  delivered_at: string | null;
  shipping_address?: ShippingAddress;
  lines: OrderLine[];
}

export interface RefundLine {
  line_item_id: number;
  quantity: number;
  amount_paise: number;
  gst_rate: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
}

export interface TicketLineItemDetail {
  line_item_id: number;
  sku?: string | null;
  title: string;
  product_type?: string | null;
  quantity: number;
}

export interface TicketAuditEntry {
  from_status: TicketStatus | null;
  to_status: TicketStatus;
  actor_role: string;
  actor_id: string;
  note?: string | null;
  created_at: string;
}

export interface Ticket {
  id: number;
  order_id: number;
  order_name?: string;
  customer_phone?: string;
  type: "RETURN";
  reason: ReturnReason;
  status: TicketStatus;
  items: { line_item_id: number; quantity: number }[];
  line_items?: TicketLineItemDetail[];
  total_units?: number;
  package_weight_grams?: number;
  refund: {
    amount_paise: number;
    lines: RefundLine[];
  };
  refund_id: string | null;
  created_at: string;
  updated_at?: string;
  note?: string | null;
  transition_note?: string | null;
  shipping_address?: ShippingAddress;
  status_history?: TicketAuditEntry[];
}

export interface CourierRate {
  courier: "ITHINK" | "SHIPDELIGHT";
  rate_paise: number;
  eta_days: number;
}

export interface CourierUnavailable {
  courier: "ITHINK" | "SHIPDELIGHT";
  reason: "TIMEOUT" | "ERROR";
}

export interface CourierRatesResponse {
  rates: CourierRate[];
  unavailable: CourierUnavailable[];
}

export interface StaffTicketListResponse {
  items: Ticket[];
  page: number;
  page_size: number;
  total: number;
}
