import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  accountRequestFilterSchema,
  accountRequestIdParamSchema,
  type AccountRequestFilterQuery,
  type AccountRequestIdParam,
} from "./account-request.schemas";
import { approveAccountRequest, listAccountRequests } from "./account-request.service";

export const accountRequestRouter = Router();

const adminOnly = sequence(authenticate, requireRole("ADMIN"));

// GET /api/v1/account-requests?status=&page=&pageSize= — signup requests,
// oldest first.
accountRequestRouter.get(
  "/",
  adminOnly,
  validate({ query: accountRequestFilterSchema }),
  async (req, res) => {
    const result = await listAccountRequests(
      readValidated<AccountRequestFilterQuery>(req, "query"),
    );
    return res.status(200).json(result);
  },
);

// POST /api/v1/account-requests/:id/approve — create the ACTIVE student
// account (with the password chosen at signup) and delete the request in one
// transaction.
accountRequestRouter.post(
  "/:id/approve",
  adminOnly,
  validate({ params: accountRequestIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AccountRequestIdParam>(req, "params");
    const result = await approveAccountRequest(id);
    return res.status(201).json(result);
  },
);
