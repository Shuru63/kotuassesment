import { apiRequest } from "@/services/http";
import { StaffRole } from "@/types";

export const authService = {
  requestOtp(phone: string) {
    return apiRequest<{ sent: boolean }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
  },

  verifyOtp(phone: string, otp: string) {
    return apiRequest<{ token: string }>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone, otp }),
    });
  },

  staffLogin(email: string, password: string) {
    return apiRequest<{ token: string; role: StaffRole }>("/api/auth/staff/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
};
