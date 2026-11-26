import { Schema } from "mongoose";
import appDB from "../db/dbConnect.ts";

const deviceSchema = new Schema(
	{
		id: {
			type: String,
			required: true,
			unique: true,
		},
		user: {
			type: String,
			required: true,
		},
		firebaseInstallationId: {
			type: String,
			required: true,
			unique: true,
		},
		platform: {
			type: String,
			enum: ["android", "ios"],
			required: true,
		},
		status: {
			type: String,
			required: true,
			default: "active",
			enum: ["active", "inactive"],
		},
	},
	{ timestamps: true },
);

export default appDB.model("Device", deviceSchema);
