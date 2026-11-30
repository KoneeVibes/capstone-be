import type { Request, Response } from "express";
import Case from "../../model/case.ts";
import { v4 as uuidv4 } from "uuid";
import User from "../../model/user.ts";
import Device from "../../model/device.ts";
import dbConnect from "../../db/dbConnect.ts";
import Notification from "../../model/notification.ts";
import sendNotification from "../../util/notification/firebase/dispatch.ts";

const suspendCase = async (req: Request, res: Response) => {
	const { caseId } = req.params || {};
	const currentUser = (
		req as Request & {
			user?: { id: string; role: string; type: string; email: string };
		}
	).user;
	if (!caseId) {
		return res.status(400).json({
			status: "fail",
			message: "Case Id not found, Cannot Proceed",
		});
	}

	const session = await dbConnect.startSession();
	session.startTransaction();

	try {
		const allowableStatuses = [
			"payment-validated",
			"assigned",
			"accepted",
			"pending-information",
			"under-review",
		] as const;
		const query = { id: caseId, status: { $in: allowableStatuses } };

		const foundCase = await Case.findOne(query).session(session);
		if (!foundCase) {
			return res.status(404).json({
				status: "fail",
				message: "Case not found.",
			});
		}

		const updateData = {
			status: "suspended",
		} as const;

		const updateOperation: Record<string, unknown> = {
			$set: updateData,
		};

		updateOperation.$push = {
			statusHistory: {
				status: "suspended",
				changedAt: new Date(),
				assigneeId: currentUser?.id,
			},
		};

		const suspendedCase = await Case.findOneAndUpdate(query, updateOperation, {
			returnDocument: "after",
			runValidators: true,
			session,
		});
		if (!suspendedCase) {
			return res.status(404).json({
				status: "fail",
				message: "Case not found.",
			});
		}

		// notification of case suspension goes to case applicant
		// include assigned staff manager's id to condition when we have that set up
		const notificationTargetUsers = await User.find({
			status: "active",
			$or: [{ email: foundCase?.applicantEmail }],
		})
			.select("id email -_id")
			.session(session);

		if (notificationTargetUsers.length > 0) {
			const notificationTargetDevices = await Device.find({
				user: { $in: notificationTargetUsers.map((user) => user.id) },
				status: "active",
			})
				.select("user firebaseInstallationId -_id")
				.lean()
				.session(session);

			const installationIdsByUser = new Map<string, string[]>();

			for (const device of notificationTargetDevices) {
				const ids = installationIdsByUser.get(device.user) ?? [];
				ids.push(device.firebaseInstallationId);
				installationIdsByUser.set(device.user, ids);
			}

			const notifications = [];

			for (const user of notificationTargetUsers) {
				const notificationId = uuidv4();
				const installationIds = installationIdsByUser.get(user.id) ?? [];

				let notificationStatus: "pending" | "sent" | "failed" | "partial";

				if (installationIds.length === 0) {
					notificationStatus = "pending";
				} else {
					const pushNotification = await sendNotification({
						installationId: installationIds,
						title: "Case Suspended",
						body: `Your case - ${foundCase?.trackingId} has been suspended. Please log in to PropertyIntel to review the details and any required next steps.`,
						data: {
							caseId: foundCase?.id,
							notificationId,
							category: "case.suspended",
						},
					});

					const successfulSends = pushNotification.responses.filter(
						(result) => result.success,
					).length;

					if (successfulSends === installationIds.length) {
						notificationStatus = "sent";
					} else if (successfulSends === 0) {
						notificationStatus = "failed";
					} else {
						notificationStatus = "partial";
					}
				}

				notifications.push(
					new Notification({
						id: notificationId,
						recipient: user.id,
						title: "Case Suspended",
						message: `Your case - ${foundCase?.trackingId} has been suspended. Please log in to PropertyIntel to review the details and any required next steps.`,
						data: {
							caseId: foundCase?.id,
							notificationId,
						},
						category: "case.suspended",
						status: notificationStatus,
					}),
				);
			}
			await Notification.insertMany(notifications, { session });
		}

		await session.commitTransaction();
		return res.status(200).json({
			status: "success",
			message: "Case suspended successfully.",
			data: suspendedCase,
		});
	} catch (error) {
		console.error(error);
		await session.abortTransaction();
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue in suspending this case. Please retry",
		});
	} finally {
		await session.endSession();
	}
};

export default suspendCase;
