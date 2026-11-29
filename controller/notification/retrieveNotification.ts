import type { Request, Response } from "express";
import User from "../../model/user.ts";
import Notification from "../../model/notification.ts";

const retrieveNotification = async (req: Request, res: Response) => {
	const currentUser = (
		req as Request & {
			user?: { id: string; role: string; type: string; email: string };
		}
	).user;
	if (!currentUser?.id) {
		return res.status(401).json({
			status: "fail",
			message: "Unauthorized action. Please sign in.",
		});
	}

	const { id } = req.params;
	if (typeof id !== "string" || !id.trim()) {
		return res.status(400).json({
			status: "fail",
			message: "A notification ID is required.",
		});
	}

	try {
		const user = await User.findOne({ id: currentUser.id })
			.select("firstName lastName -_id")
			.lean()
			.exec();
		if (!user) {
			return res.status(404).json({
				status: "fail",
				message: "User not found.",
			});
		}

		const recipientName = [user.firstName, user.lastName]
			.filter(
				(name): name is string =>
					typeof name === "string" && name.trim().length > 0,
			)
			.map((name) => name.trim())
			.join(" ");

		const notification = await Notification.findOneAndUpdate(
			{
				id,
				recipient: currentUser.id,
			},
			{ $set: { status: "opened" } },
			{
				returnDocument: "after",
				runValidators: true,
			},
		)
			.select(
				"id recipient title message data category status createdAt updatedAt -_id",
			)
			.lean()
			.exec();
		if (!notification) {
			return res.status(404).json({
				status: "fail",
				message: "Notification not found.",
			});
		}

		return res.status(200).json({
			status: "success",
			message: "Notification retrieved and marked as opened.",
			data: {
				...notification,
				recipient: recipientName,
			},
		});
	} catch (error) {
		console.error(error);
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue retrieving the notification. Please retry.",
		});
	}
};

export default retrieveNotification;
