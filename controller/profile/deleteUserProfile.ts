import type { Request, Response } from "express";
import OTP from "../../model/otp.ts";
import Device from "../../model/device.ts";
import Notification from "../../model/notification.ts";
import User from "../../model/user.ts";
import Search from "../../model/search.ts";

type AuthenticatedRequest = Request & {
	user?: { id: string; type: string; email: string };
};

const deleteUserProfile = async (req: Request, res: Response) => {
	const currentUser = (req as AuthenticatedRequest).user;

	if (!currentUser) {
		return res.status(401).json({
			status: "fail",
			message: "Authentication is required.",
		});
	}

	if (currentUser.type !== "registered-client") {
		return res.status(403).json({
			status: "fail",
			message: "Only registered clients can delete their profile.",
		});
	}

	const session = await User.db.startSession();

	try {
		let userDeleted = false;

		await session.withTransaction(async () => {
			const result = await User.deleteOne(
				{
					id: currentUser.id,
					type: "registered-client",
					status: "active",
				},
				{ session },
			);

			if (result.deletedCount === 0) {
				return;
			}

			userDeleted = true;

			await OTP.deleteMany({ requester: currentUser.email }, { session });
			await Search.deleteMany({ requester: currentUser.id }, { session });
			await Device.deleteMany({ user: currentUser.id }, { session });
			await Notification.deleteMany({ recipient: currentUser.id }, { session });
		});

		if (!userDeleted) {
			return res.status(404).json({
				status: "fail",
				message: "Active user not found.",
			});
		}

		return res.status(200).json({
			status: "success",
			message:
				"Profile and associated OTP, search, device, and notification data deleted successfully.",
		});
	} catch (error) {
		console.error("Failed to delete user profile:", error);
		return res.status(500).json({
			status: "fail",
			message:
				"Unable to delete this user profile. Please contact the administrator.",
		});
	} finally {
		await session.endSession();
	}
};

export default deleteUserProfile;
