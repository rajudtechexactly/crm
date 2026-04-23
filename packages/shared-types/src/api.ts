export type ApiSuccess<T> = {
  success: true;
  data: T;
  meta?: { page?: number; total?: number; limit?: number };
};

export type ApiError = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string }>;
    /** Opaque error-specific payload (e.g., DUPLICATE_CONTACT_EMAIL → { existingContactId, existingName }). */
    meta?: Record<string, unknown>;
  };
};

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
