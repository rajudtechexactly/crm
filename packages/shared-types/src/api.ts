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
  };
};

export type ApiResponse<T> = ApiSuccess<T> | ApiError;
