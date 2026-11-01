import { Router } from "express";

import { authenticate } from "../../middleware/auth";
import { sequence } from "../../middleware/compose";
import { requireRole } from "../../middleware/requireRole";
import { readValidated, validate } from "../../middleware/validate";
import {
  accountRequestFilterSchema,
  accountRequestIdParamSchema,
  approveAccountRequestSchema,
  type AccountRequestFilterQuery,
  type AccountRequestIdParam,
  type ApproveAccountRequestInput,
} from "./account-request.schemas";
import {
  approveAccountRequest,
  listAccountRequests,
  previewAccountRequestAutoAssign,
} from "./account-request.service";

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

// GET /api/v1/account-requests/:id/auto-assign-preview — the paths this
// request's profile would be auto-assigned at approval, with their courses.
accountRequestRouter.get(
  "/:id/auto-assign-preview",
  adminOnly,
  validate({ params: accountRequestIdParamSchema }),
  async (req, res) => {
    const { id } = readValidated<AccountRequestIdParam>(req, "params");
    const result = await previewAccountRequestAutoAssign(id);
    return res.status(200).json(result);
  },
);

// POST /api/v1/account-requests/:id/approve — create the ACTIVE student
// account (with the password chosen at signup) and delete the request in one
// transaction. The optional `pathIds` body narrows the auto-assign to the
// paths the admin kept in the preview dialog.
accountRequestRouter.post(
  "/:id/approve",
  adminOnly,
  validate({ params: accountRequestIdParamSchema, body: approveAccountRequestSchema }),
  async (req, res) => {
    const { id } = readValidated<AccountRequestIdParam>(req, "params");
    const { pathIds } = readValidated<ApproveAccountRequestInput>(req, "body") ?? {};
    const result = await approveAccountRequest(id, pathIds);
    return res.status(201).json(result);
  },
);
