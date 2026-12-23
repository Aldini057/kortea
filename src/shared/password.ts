export interface PasswordChecks {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  isValid: boolean;
}

export const PASSWORD_POLICY_ERROR =
  'La contraseña debe tener al menos 8 caracteres, 1 mayúscula, 1 minúscula y 1 número.';

export function checkPasswordStrength(password: string): PasswordChecks {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    isValid: minLength && hasUpper && hasLower && hasNumber
  };
}

export function isStrongPassword(password: string): boolean {
  return checkPasswordStrength(password).isValid;
}
