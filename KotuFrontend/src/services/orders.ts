import { apiRequest } from "@/services/http";
import { Order } from "@/types";

export const orderService = {
  getMyOrders(token: string) {
    return apiRequest<{ orders: Order[] }>("/api/me/orders", { token });
  },
};
