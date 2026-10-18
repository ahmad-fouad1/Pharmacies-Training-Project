import jwt from "jsonwebtoken";

import { env } from "../config/env";
import type { ApiRole } from "./roles";

// --------------------------------------------------
// JWT Payload
// --------------------------------------------------

export type JwtPayload = {
  sub: string;
  role: ApiRole;
};

// --------------------------------------------------
// Create Access Token
// --------------------------------------------------

export const signAccessToken = (
  payload: JwtPayload
) => {
  return jwt.sign(
    payload,
    env.JWT_SECRET,
    {
      expiresIn:
        env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    }
  );
};

// --------------------------------------------------
// Verify Access Token
// --------------------------------------------------

export const verifyAccessToken = (token: string) => {
  return jwt.verify(
    token,
    env.JWT_SECRET
  ) as JwtPayload;
};