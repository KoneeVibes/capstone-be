import { v4 as uuidv4 } from "uuid";
import isValidString from "../../validator/isValidString.ts";
import Case from "../../model/case.ts";
import User from "../../model/user.ts";
import Device from "../../model/device.ts";
import Notification from "../../model/notification.ts";
import Invoice from "../../model/invoice.ts";
import dbConnect from "../../db/dbConnect.ts";
import koboToNaira from "../../helper/convertKoboToNaira.ts";
import sendEmail from "../../util/notification/resend/emailSender.ts";
import { paymentAcknowledgementTemplate } from "../../view/invoice/paymentAcknowledgement.ts";
import sendNotification from "../../util/notification/firebase/dispatch.ts";

const chargeSuccess = async (event: any) => {
	const { reference, amount, currency } = event || {};
	if (![reference].every(isValidString)) {
		return {
			status: "fail",
			message: "Invalid transaction reference, Cannot Proceed",
		};
	}

	const session = await dbConnect.startSession();
	session.startTransaction();

	try {
		const foundInvoice = await Invoice.findOne({
			transactionReference: reference,
		}).session(session);
		if (!foundInvoice) {
			await session.abortTransaction();
			return {
				status: "fail",
				message: "Invoice not found",
			};
		}
		if (foundInvoice.status === "paid") {
			await session.abortTransaction();
			return {
				status: "success",
				message: "Invoice has already been processed.",
			};
		}

		const foundCase = await Case.findOne({ id: foundInvoice?.caseId }).session(
			session,
		);
		if (!foundCase) {
			await session.abortTransaction();
			return {
				status: "fail",
				message: "Case not found",
			};
		}

		const updatedInvoice = await Invoice.findOneAndUpdate(
			{ transactionReference: reference },
			{ $set: { status: "paid" } },
			{
				session,
				returnDocument: "after",
				runValidators: true,
			},
		);
		if (!updatedInvoice) {
			await session.abortTransaction();
			return {
				status: "fail",
				message: "Invoice failed to update.",
			};
		}

		const updateData = {
			status: "payment-validated",
		} as const;

		const updateOperation: Record<string, unknown> = {
			$set: updateData,
		};

		updateOperation.$push = {
			statusHistory: {
				status: "payment-validated",
				changedAt: new Date(),
				note: "This is a system activity",
			},
		};

		const updatedCase = await Case.findOneAndUpdate(
			{ id: foundInvoice?.caseId },
			updateOperation,
			{
				session,
				returnDocument: "after",
				runValidators: true,
			},
		);
		if (!updatedCase) {
			await session.abortTransaction();
			return {
				status: "fail",
				message: "Case failed to update.",
			};
		}

		// notification of payment-validation goes to super-admin and case applicant
		const notificationTargetUsers = await User.find({
			status: "active",
			$or: [
				{ type: "staff", role: "super-admin" },
				{ email: foundCase.applicantEmail },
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
						title: "Payment Confirmed",
						body: `Payment for case - ${foundCase.trackingId} has been successfully validated`,
						data: {
							caseId: foundCase?.id,
							notificationId,
							category: "case.payment-validated",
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
						title: "Payment Confirmed",
						message: `Payment for case - ${foundCase.trackingId} has been successfully validated`,
						data: {
							caseId: foundCase.id,
							notificationId,
						},
						category: "case.payment-validated",
						status: notificationStatus,
					}),
				);
			}
			await Notification.insertMany(notifications, { session });
		}

		const templateConfig = {
			customerName: foundCase?.applicantName,
			amount: `${currency}${koboToNaira(amount)}`,
			paymentReference: reference,
		};
		const html = paymentAcknowledgementTemplate(templateConfig);
		const mailConfig = {
			email: foundCase?.applicantEmail,
			html,
			subject: `Payment Confirmed — ${reference}`,
		};
		await sendEmail(mailConfig);

		await session.commitTransaction();
		return {
			status: "success",
			message: "Invoice and case statuses updated successfully",
		};
	} catch (error) {
		console.error(
			`Server encountered an issue in updating invoice and cases statuses. Please retry ${error}`,
		);
		await session.abortTransaction();
		return {
			status: "fail",
			message:
				"Server encountered an issue with handling the charge.success event",
		};
	} finally {
		await session.endSession();
	}
};

export default chargeSuccess;
