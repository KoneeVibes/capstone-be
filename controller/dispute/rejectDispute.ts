import type { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import Case from "../../model/case.ts";
import User from "../../model/user.ts";
import Device from "../../model/device.ts";
import Dispute from "../../model/dispute.ts";
import Notification from "../../model/notification.ts";
import dbConnect from "../../db/dbConnect.ts";
import isValidString from "../../validator/isValidString.ts";
import sendNotification from "../../util/notification/firebase/dispatch.ts";

const rejectDispute = async (req: Request, res: Response) => {
	const { disputeId } = req.params;
	const { rejectionNote } = req.body;
	const currentUser = (
		req as Request & {
			user?: { id: string; role: string; type: string; email: string };
		}
	).user;

	if (![disputeId, rejectionNote].every(isValidString)) {
		return res.status(400).json({
			status: "fail",
			message: "Invalid dispute id or no rejection note found, Cannot Proceed",
		});
	}

	const session = await dbConnect.startSession();
	session.startTransaction();

	try {
		const query = {
			id: disputeId,
			status: "open",
		} as const;
		const updateData = {
			status: "rejected",
			rejectionNote,
		};
		const foundDispute = await Dispute.findOne(query).session(session);
		if (!foundDispute) {
			return res.status(404).json({
				status: "fail",
				message: "Dispute not found.",
			});
		}

		const foundCase = await Case.findOne({ id: foundDispute.caseId }).session(
			session,
		);
		// include assigned staff manager's id to condition when we have that set up
		if (!foundCase || foundCase?.assigneeId !== currentUser?.id) {
			return res.status(401).json({
				status: "fail",
				message: "Only the assigned staff member may reject the dispute.",
			});
		}

		const rejectedDispute = await Dispute.findOneAndUpdate(
			query,
			{ $set: updateData },
			{
				returnDocument: "after",
				runValidators: true,
				session,
			},
		);
		if (!rejectedDispute) {
			return res.status(404).json({
				status: "fail",
				message: "Failed to reject dispute.",
			});
		}

		// notification of dispute rejection goes to super-admin and case applicant
		// include assigned staff manager's id to condition when we have that set up
		const notificationTargetUsers = await User.find({
			status: "active",
			$or: [
				{ type: "staff", role: "super-admin" },
				{ email: foundCase?.applicantEmail },
			],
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
						title: "Dispute Rejected",
						body: `A dispute raised against case - ${foundCase?.trackingId} has been reviewed and rejected`,
						data: {
							caseId: foundCase?.id,
							notificationId,
							category: "dispute.rejected",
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
						title: "Dispute Rejected",
						message: `A dispute raised against case - ${foundCase?.trackingId} has been reviewed and rejected`,
						data: {
							caseId: foundCase?.id,
							notificationId,
						},
						category: "dispute.rejected",
						status: notificationStatus,
					}),
				);
			}
			await Notification.insertMany(notifications, { session });
		}

		await session.commitTransaction();
		return res.status(200).json({
			status: "success",
			message: "Dispute rejected successfully.",
			data: rejectedDispute,
		});
	} catch (error) {
		console.error(error);
		await session.abortTransaction();
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue while rejecting this case. Please retry.",
		});
	} finally {
		await session.endSession();
	}
};

export default rejectDispute;
