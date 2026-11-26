import type { Request, Response } from "express";
import User from "../../model/user.ts";
import Notification from "../../model/notification.ts";

const validStatuses = [
	"pending",
	"sent",
	"opened",
	"failed",
	"partial",
] as const;

type NotificationStatus = (typeof validStatuses)[number];

const parsePositiveInteger = (
	value: unknown,
	defaultValue: number,
): number | null => {
	if (value === undefined) return defaultValue;
	if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;

	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
};

const retrieveAllNotification = async (req: Request, res: Response) => {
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

	const { page, perPage, status } = req.query;
	const pageNumber = parsePositiveInteger(page, 1);
	const limit = parsePositiveInteger(perPage, 10);

	if (pageNumber === null || limit === null || limit > 100) {
		return res.status(400).json({
			status: "fail",
			message: "Page must be positive, and perPage must be between 1 and 100.",
		});
	}

	if (
		status !== undefined &&
		(typeof status !== "string" ||
			!validStatuses.includes(status as NotificationStatus))
	) {
		return res.status(400).json({
			status: "fail",
			message: `Status must be one of: ${validStatuses.join(", ")}.`,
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

		const query: {
			recipient: string;
			status?: NotificationStatus;
		} = { recipient: currentUser.id };

		if (typeof status === "string") {
			query.status = status as NotificationStatus;
		}

		const skip = (pageNumber - 1) * limit;

		const [total, notifications] = await Promise.all([
			Notification.countDocuments(query).exec(),
			Notification.find(query)
				.select(
					"id recipient title message data category status createdAt updatedAt -_id",
				)
				.sort({ createdAt: -1 })
				.skip(skip)
				.limit(limit)
				.lean()
				.exec(),
		]);

		return res.status(200).json({
			status: "success",
			message: "Notifications retrieved successfully.",
			data: notifications.map((notification) => ({
				...notification,
				recipient: recipientName,
			})),
			meta: {
				page: pageNumber,
				perPage: limit,
				total,
				totalPages: Math.ceil(total / limit),
			},
		});
	} catch (error) {
		console.error(error);
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue retrieving notifications. Please retry.",
		});
	}
};

export default retrieveAllNotification;
