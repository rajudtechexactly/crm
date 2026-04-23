import axios, { AxiosError, type AxiosResponse } from "axios";
import type { ApiResponse, ApiSuccess } from "@crm/shared-types";
import { ApiClientError } from "@/shared/api/client";
import { useAdminAuthStore } from "../store/adminAuth";

// Separate axios instance for the platform admin realm. Uses its own bearer
// from `crm.admin.auth` so it never collides with tenant auth (different
// localStorage key, different store). 401 here bounces to /admin/login.
const instance = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

instance.interceptors.request.use((cfg) => {
  const token = useAdminAuthStore.getState().accessToken;
  if (token && !cfg.headers.Authorization) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

function unwrap(res: AxiosResponse): AxiosResponse {
  const body = res.data as ApiResponse<unknown>;
  if (body && typeof body === "object" && "success" in body) {
    if (body.success) {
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

instance.interceptors.response.use(unwrap, (err: AxiosError) => {
  const status = err.response?.status;
  if (status === 401) {
    useAdminAuthStore.getState().clear();
    if (
      typeof window !== "undefined" &&
      window.location.pathname !== "/admin/login"
    ) {
      window.location.assign("/admin/login");
    }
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

export const adminApi = instance;
