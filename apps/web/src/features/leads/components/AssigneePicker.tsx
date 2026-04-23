import { Select } from "@/shared/ui/Select";
import { useMembers } from "@/features/team/api/useMembers";

type Props = {
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  id?: string;
  /** When true, the "Unassigned" option is rendered. */
  allowUnassign?: boolean;
};

export function AssigneePicker({
  value,
  onChange,
  disabled,
  id,
  allowUnassign = true,
}: Props) {
  const { data: members, isLoading } = useMembers();

  return (
    <Select
      id={id}
      value={value ?? ""}
      disabled={disabled || isLoading}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v === "" ? null : v);
      }}
    >
      {allowUnassign && <option value="">Unassigned</option>}
      {(members ?? []).map((m) => {
        const label = m.name ? `${m.name} (${m.email})` : m.email;
        const suffix =
          m.role === "OWNER" ? " · OWNER" : m.role === "ADMIN" ? " · ADMIN" : "";
        return (
          <option key={m.id} value={m.id}>
            {label}
            {suffix}
          </option>
        );
      })}
    </Select>
  );
}
