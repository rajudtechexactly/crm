import { z } from "zod";

const nameRule = z
  .string()
  .trim()
  .min(2, "At least 2 characters")
  .max(80, "At most 80 characters");

export const signupSchema = z.object({
  name: nameRule,
  email: z.string().trim().toLowerCase().email("Invalid email"),
  password: z
    .string()
    .min(10, "At least 10 characters")
    .regex(/[a-z]/, "Must include a lowercase letter")
    .regex(/[A-Z]/, "Must include an uppercase letter")
    .regex(/[0-9]/, "Must include a digit"),
  orgName: z
    .string()
    .trim()
    .min(3, "At least 3 characters")
    .max(80, "At most 80 characters"),
});

export type SignupInput = z.infer<typeof signupSchema>;

export type SignupResponse = {
  userId: string;
  tenantId: string;
};

export const verifyTokenSchema = z.object({
  token: z.string().min(10),
});

export type VerifyTokenInput = z.infer<typeof verifyTokenSchema>;

export type Role = "OWNER" | "ADMIN" | "MEMBER";

export const ROLE_RANK: Record<Role, number> = {
  MEMBER: 1,
  ADMIN: 2,
  OWNER: 3,
};

export function hasRole(actual: Role, min: Role): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[min];
}

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email"),
  password: z.string().min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export type CurrentUser = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  tenantId: string;
};

export const profileUpdateSchema = z.object({
  name: nameRule,
});

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export type LoginResponse = {
  accessToken: string;
  user: CurrentUser;
};

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email("Invalid email"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

const passwordRule = z
  .string()
  .min(10, "At least 10 characters")
  .regex(/[a-z]/, "Must include a lowercase letter")
  .regex(/[A-Z]/, "Must include an uppercase letter")
  .regex(/[0-9]/, "Must include a digit");

export const resetPasswordSchema = z.object({
  token: z.string().min(10, "Invalid reset link"),
  password: passwordRule,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const inviteSchema = z.object({
  name: nameRule,
  email: z.string().trim().toLowerCase().email("Invalid email"),
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]),
});

export type InviteInput = z.infer<typeof inviteSchema>;

export const acceptInviteSchema = z.object({
  token: z.string().min(10, "Invalid invite link"),
  password: passwordRule,
});

export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;

export type InviteInfo = {
  email: string;
  name: string | null;
  role: Role;
  tenantName: string;
  invitedBy: string;
};
