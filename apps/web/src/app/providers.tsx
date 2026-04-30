import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import type { ReactNode } from "react";

// Exported so module-level subscribers (e.g. useCall) can invalidate
// query keys without going through a React component tree.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster
        richColors
        closeButton
        expand
        position="top-right"
        duration={3500}
        toastOptions={{
          classNames: {
            toast: "shadow-lg border border-slate-200",
            title: "font-medium",
          },
        }}
      />
    </QueryClientProvider>
  );
}
