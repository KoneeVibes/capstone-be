import express from "express";
import isAuthorized from "../middleware/authorization.ts";
import retrieveAllNotification from "../controller/notification/retrieveAllNotification.ts";
import retrieveNotification from "../controller/notification/retrieveNotification.ts";

const router = express.Router();

// routes open to only authenticated user types
router.get("/", isAuthorized, retrieveAllNotification);
router.get("/:id", isAuthorized, retrieveNotification);

export default router;
