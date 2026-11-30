import type { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import User from "../../model/user.ts";
import Device from "../../model/device.ts";
import Case from "../../model/case.ts";
import Notification from "../../model/notification.ts";
import dbConnect from "../../db/dbConnect.ts";
import { v2 as cloudinary } from "cloudinary";
import sendNotification from "../../util/notification/firebase/dispatch.ts";

const submitCaseReport = async (req: Request, res: Response) => {
	const files = req.files as
		| { inquiryReport?: Express.Multer.File[] }
		| undefined;
	const attachment = files?.inquiryReport?.map((file) => file.path) ?? [];
	const { caseId } = req.params;
	const currentUser = (
		req as Request & {
			user?: { id: string; role: string; type: string; email: string };
		}
	).user;

	if (!caseId || !currentUser?.id) {
		return res.status(400).json({
			status: "fail",
			message: "Case ID or authenticated user was not found. Cannot proceed.",
		});
	}
	if (!Array.isArray(attachment) || attachment.length < 1) {
		return res.status(400).json({
			status: "fail",
			message: "Attachment not found. Cannot proceed.",
		});
	}

	const session = await dbConnect.startSession();
	session.startTransaction();

	try {
		const query = {
			id: caseId,
			status: {
				$in: ["accepted", "under-review", "disputed"],
			},
			assigneeId: { $in: [currentUser?.id] }, // remove this field only if currentUser?.id is assigned staff manager's id when we have that set-up
		} as const;

		const foundCase = await Case.findOne(query).session(session);
		if (!foundCase) {
			return res.status(404).json({
				status: "fail",
				message: "Case not found.",
			});
		}
		const previousCaseReport = foundCase?.inquiryReport;

		const updateData = {
			inquiryReport: attachment,
			status: "under-review",
		};
		const updateOperation: Record<string, unknown> = {
			$set: updateData,
		};
		updateOperation.$push = {
			statusHistory: {
				status: "under-review",
				changedAt: new Date(),
				assigneeId: currentUser?.id,
			},
		};

		const updatedCase = await Case.findOneAndUpdate(query, updateOperation, {
			returnDocument: "after",
			runValidators: true,
			session,
		});
		if (!updatedCase) {
			return res.status(404).json({
				status: "fail",
				message: "Case report could not be submitted.",
			});
		}

		const hasPreviousCaseReport =
			Array.isArray(previousCaseReport) && previousCaseReport.length > 0;
		if (hasPreviousCaseReport && Array.isArray(previousCaseReport)) {
			await Promise.all(
				previousCaseReport.map(async (doc) => {
					if (typeof doc !== "string") return;
					const cloudinaryId = doc.split("/").pop()?.split(".")[0];
					if (!cloudinaryId) return;
					await cloudinary.uploader.destroy(`case report/${cloudinaryId}`);
				}),
			);
		}

		// notification of report submission goes to super-admin and case applicant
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
						title: "Case Under Review",
						body: `Report for case - ${foundCase?.trackingId} has been submitted and is currently under review. You will be notified when there is a further update`,
						data: {
							caseId: foundCase?.id,
							notificationId,
							category: "case.under-review",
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
						title: "Case Under Review",
						message: `Case - ${foundCase?.trackingId} is currently under review. You will be notified when there is a further update.`,
						data: {
							caseId: foundCase?.id,
							notificationId,
						},
						category: "case.under-review",
						status: notificationStatus,
					}),
				);
			}
			await Notification.insertMany(notifications, { session });
		}

		await session.commitTransaction();
		return res.status(200).json({
			status: "success",
			message: "Case report submitted successfully.",
			data: updatedCase,
		});
	} catch (error) {
		console.error(error);
		await session.abortTransaction();
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue in submitting case report. Please retry",
		});
	} finally {
		await session.endSession();
	}
};

export default submitCaseReport;
