import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import type { ReactNode } from "react";

const queryClient = new QueryClient({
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
