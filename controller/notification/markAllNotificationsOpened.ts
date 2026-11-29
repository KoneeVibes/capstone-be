import type { Request, Response } from "express";
import Notification from "../../model/notification.ts";

type AuthenticatedRequest = Request & {
	user?: { id: string };
};

const markAllNotificationsOpened = async (req: Request, res: Response) => {
	const currentUser = (req as AuthenticatedRequest).user;
	if (!currentUser?.id) {
		return res.status(401).json({
			status: "fail",
			message: "Authentication is required.",
		});
	}

	try {
		const result = await Notification.updateMany(
			{ recipient: currentUser.id },
			{ $set: { status: "opened" } },
			{ runValidators: true },
		);

		return res.status(200).json({
			status: "success",
			message: "All notifications marked as opened.",
			data: {
				matchedCount: result.matchedCount,
				modifiedCount: result.modifiedCount,
			},
		});
	} catch (error) {
		console.error("Failed to mark all notifications as opened:", error);
		return res.status(500).json({
			status: "fail",
			message: "Unable to update notifications. Please retry.",
		});
	}
};

export default markAllNotificationsOpened;
