import { useAuthStore } from "@/shared/auth/store";

export function useLogout() {
  const clear = useAuthStore((s) => s.clear);
  return {
    logout: () => clear(),
    isPending: false as const,
  };
}
