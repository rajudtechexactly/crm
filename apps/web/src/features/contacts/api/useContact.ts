import { useQuery } from "@tanstack/react-query";
import { api } from "@/shared/api/client";
import type { Contact } from "@crm/shared-types";

async function fetchContact(id: string): Promise<Contact> {
  const res = await api.get<Contact>(`/contacts/${id}`);
  return res.data;
}

export function useContact(id: string | null) {
  return useQuery<Contact>({
    queryKey: ["contacts", "detail", id],
    queryFn: () => fetchContact(id!),
    enabled: !!id,
  });
}
