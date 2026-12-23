import { Check } from 'lucide-react';
import { checkPasswordStrength } from '../shared/password.js';

interface PasswordChecklistProps {
  password: string;
  className?: string;
  layout?: 'wrap' | 'grid';
}

export function PasswordChecklist({
  password,
  className = '',
  layout = 'wrap'
}: PasswordChecklistProps) {
  const checks = checkPasswordStrength(password);
  const items = [
    { key: 'minLength', label: '8+ caracteres', met: checks.minLength },
    { key: 'hasUpper', label: '1 mayúscula', met: checks.hasUpper },
    { key: 'hasLower', label: '1 minúscula', met: checks.hasLower },
    { key: 'hasNumber', label: '1 número', met: checks.hasNumber }
  ];

  return (
    <div
      className={`${
        layout === 'grid' ? 'grid grid-cols-2 gap-1.5' : 'flex flex-wrap gap-1.5'
      } mt-2 ${className}`.trim()}
      aria-live="polite"
      aria-label="Requisitos de contraseña"
    >
      {items.map((item) => (
        <span
          key={item.key}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
            item.met
              ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
              : 'text-[#9A9AA3]/70 bg-white/[0.03] border-white/[0.06]'
          }`}
        >
          {item.met ? (
            <Check className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
          ) : (
            <span className="w-1.5 h-1.5 rounded-full bg-white/25 shrink-0" aria-hidden="true" />
          )}
          {item.label}
        </span>
      ))}
    </div>
  );
}
