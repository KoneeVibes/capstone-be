import { Schema } from "mongoose";
import appDB from "../db/dbConnect.ts";

const notificationSchema = new Schema(
	{
		id: {
			type: String,
			required: true,
			unique: true,
		},
		recipient: {
			type: String,
			required: true,
		},
		title: {
			type: String,
			required: true,
		},
		message: {
			type: String,
			required: true,
		},
		data: {
			type: Schema.Types.Mixed,
			default: {},
		},
		category: {
			type: String,
			required: true,
			enum: [
				"case.payment-validated",
				"case.disputed",
				"case.assigned",
				"case.accepted",
				"case.pending-information",
				"case.under-review",
				"case.closed",
				"case.suspended",
				"dispute.rejected",
			],
		},
		status: {
			type: String,
			required: true,
			default: "pending",
			enum: ["pending", "sent", "opened", "failed", "partial"],
		},
	},
	{ timestamps: true },
);

notificationSchema.index({
	recipient: 1,
	createdAt: -1,
});

export default appDB.model("Notification", notificationSchema);
