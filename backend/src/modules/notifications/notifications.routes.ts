import { Router } from "express";
import { sequence } from "../../middleware/compose";
import { authenticate } from "../../middleware/auth";
import { readValidated, validate } from "../../middleware/validate";
import { pushSubscriptionSchema, type PushSubscriptionInput } from "./notifications.schemas";
import {
  getVapidPublicKey,
  registerSubscription,
  unregisterSubscription,
} from "./notifications.service";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/vapid-public-key",
  (_req, res) => {
    res.status(200).json({ publicKey: getVapidPublicKey() });
  },
);

notificationsRouter.post(
  "/subscribe",
  sequence(authenticate),
  validate({ body: pushSubscriptionSchema }),
  async (req, res) => {
    const subscription = readValidated<PushSubscriptionInput>(req, "body");
    await registerSubscription(req.user!.id, subscription);
    res.status(201).json({ success: true });
  },
);

notificationsRouter.delete(
  "/unsubscribe",
  sequence(authenticate),
  async (req, res) => {
    const { endpoint } = req.query;
    if (typeof endpoint !== "string") {
      return res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "endpoint query parameter is required" },
      });
    }
    await unregisterSubscription(req.user!.id, endpoint);
    res.status(200).json({ success: true });
  },
);
