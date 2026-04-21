import jwt, { type SignOptions } from "jsonwebtoken";
import { config } from "./config.js";

export type AccessPayload = {
  sub: string;
  tenantId: string;
  role: string;
};

export function signAccess(payload: AccessPayload): string {
  const opts: SignOptions = {
    expiresIn: config.jwt.accessTtl as SignOptions["expiresIn"],
  };
  return jwt.sign(payload, config.jwt.accessSecret, opts);
}

export function verifyAccess(token: string): AccessPayload {
  return jwt.verify(token, config.jwt.accessSecret) as AccessPayload;
}
