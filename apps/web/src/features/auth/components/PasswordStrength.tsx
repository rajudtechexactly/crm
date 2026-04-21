type Score = 0 | 1 | 2 | 3 | 4;

function calc(pw: string): { score: Score; label: string } {
  let s = 0;
  if (pw.length >= 10) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw) && pw.length >= 12) s++;
  const labels = ["", "Weak", "Fair", "Good", "Strong"];
  return { score: s as Score, label: labels[s]! };
}

export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  const { score, label } = calc(password);
  if (score === 0) return null;

  const colors = ["", "bg-red-400", "bg-amber-400", "bg-emerald-400", "bg-emerald-500"];
  const activeColor = colors[score]!;

  return (
    <div className="mt-1 flex items-center gap-2">
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors ${
              i <= score ? activeColor : "bg-slate-200"
            }`}
          />
        ))}
      </div>
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
    </div>
  );
}
