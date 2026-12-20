import jwt from "jsonwebtoken";

import { env } from "../config/env";
import type { ApiRole } from "./roles";

// --------------------------------------------------
// JWT Payload
// --------------------------------------------------

export type JwtPayload = {
  sub: string;
  role: ApiRole;
  ver?: number;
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
      algorithm: "HS256",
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
    env.JWT_SECRET,
    {
      algorithms: ["HS256"],
    }
  ) as JwtPayload;
};