import axios, { AxiosError, type AxiosResponse } from "axios";
import { toast } from "sonner";
import type { ApiResponse, ApiSuccess } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Array<{ field: string; message: string }>,
    /** Opaque error-specific payload (e.g. DUPLICATE_CONTACT_EMAIL → { existingContactId, existingName }). */
    public readonly meta?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const instance = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

instance.interceptors.request.use((cfg) => {
  const token = useAuthStore.getState().accessToken;
  if (token && !cfg.headers.Authorization) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

function unwrapEnvelope(res: AxiosResponse): AxiosResponse {
  const body = res.data as ApiResponse<unknown>;
  if (body && typeof body === "object" && "success" in body) {
    if (body.success) {
      // Preserve `meta` on the AxiosResponse so paginated callers can read it
      // alongside the unwrapped `data` payload.
      return { ...res, data: body.data, meta: body.meta } as AxiosResponse & {
        meta?: ApiSuccess<unknown>["meta"];
      };
    }
    throw new ApiClientError(
      body.error.code,
      body.error.message,
      res.status,
      body.error.details,
      body.error.meta,
    );
  }
  return res;
}

instance.interceptors.response.use(unwrapEnvelope, (err: AxiosError) => {
  const status = err.response?.status;

  // Stateless auth: a 401 means the token is gone or invalid. Clear and bounce.
  if (status === 401) {
    useAuthStore.getState().clear();
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.location.assign("/login");
    }
  }

  // Global feedback for permission denials.
  if (status === 403) {
    toast.error("You don't have permission for that.");
  }

  if (err.response) {
    const body = err.response.data as ApiResponse<unknown>;
    if (body && typeof body === "object" && "success" in body && !body.success) {
      return Promise.reject(
        new ApiClientError(
          body.error.code,
          body.error.message,
          err.response.status,
          body.error.details,
          body.error.meta,
        ),
      );
    }
  }
  return Promise.reject(
    new ApiClientError(
      "NETWORK_ERROR",
      err.message ?? "Network error",
      err.response?.status ?? 0,
    ),
  );
});

export const api = instance;
