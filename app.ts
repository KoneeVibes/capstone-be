import express, { type Express } from "express";
import bodyParser from "body-parser";
import cors from "cors";
import cookieParser from "cookie-parser";
import corsOptions from "./helper/corsOption.ts";
import swaggerUI from "swagger-ui-express";
import swaggerSpec from "./doc/swagger.ts";
import staffRoutes from "./route/staff.ts";
import caseRoutes from "./route/case.ts";
import miscRoutes from "./route/misc.ts";
import invoiceRoutes from "./route/invoice.ts";
import disputeRoutes from "./route/dispute.ts";
import searchRoutes from "./route/search.ts";
import dashboardRoutes from "./route/dashboard.ts";
import authRoutes from "./route/authentication.ts";
import profileRoutes from "./route/profile.ts";
import notificationRoutes from "./route/notification.ts";
import webhook from "./route/webhook.ts";

// app instance
const app: Express = express();

// middleware
app.use(cors(corsOptions));
app.use(cookieParser());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.json());

// docs
app.disable("x-powered-by");
app.use("/api-docs", swaggerUI.serve, swaggerUI.setup(swaggerSpec));

// webhook
app.use("/api/v1/webhook", webhook);

// api routes:
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/staff", staffRoutes);
app.use("/api/v1/case", caseRoutes);
app.use("/api/v1/misc", miscRoutes);
app.use("/api/v1/invoice", invoiceRoutes);
app.use("/api/v1/dispute", disputeRoutes);
app.use("/api/v1/search", searchRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/notification", notificationRoutes);

export { app };
