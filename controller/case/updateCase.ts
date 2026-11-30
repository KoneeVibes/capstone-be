import type { Request, Response } from "express";
import { v4 as uuidv4 } from "uuid";
import Case from "../../model/case.ts";
import User from "../../model/user.ts";
import Device from "../../model/device.ts";
import Dispute from "../../model/dispute.ts";
import Notification from "../../model/notification.ts";
import sendEmail from "../../util/notification/resend/emailSender.ts";
import { caseClosureNotificationTemplate } from "../../view/case/caseClosureNotification.ts";
import sendNotification from "../../util/notification/firebase/dispatch.ts";

const editableStatuses = [
	"assigned",
	"accepted",
	"closed",
	"disputed",
	"pending-information",
] as const;

type EditableStatus = (typeof editableStatuses)[number];

const isEditableStatus = (value: unknown): value is EditableStatus =>
	typeof value === "string" &&
	(editableStatuses as readonly string[]).includes(value);

const assignmentRoles = ["super-admin", "admin", "manager"] as const;

class ControllerError extends Error {
	readonly statusCode: number;
	constructor(statusCode: number, message: string) {
		super(message);
		this.statusCode = statusCode;
	}
}

const getFileExtension = (fileUrl: string): string => {
	const pathname = new URL(fileUrl).pathname;
	const filename = decodeURIComponent(pathname.split("/").pop() ?? "");
	const match = filename.match(/\.([a-z0-9]+)$/i);
	return match ? `.${match[1].toLowerCase()}` : "";
};

const updateCase = async (req: Request, res: Response) => {
	const { caseId } = req.params;
	const currentUser = (
		req as Request & {
			user?: { id: string; role: string; type: string; email: string };
		}
	).user;

	if (!caseId || !currentUser?.id || !currentUser.role) {
		return res.status(400).json({
			status: "fail",
			message: "Case ID or authenticated user was not found. Cannot proceed.",
		});
	}

	const body = req.body ?? {};
	const hasStatus = Object.prototype.hasOwnProperty.call(body, "status");
	const hasAssigneeId = Object.prototype.hasOwnProperty.call(
		body,
		"assigneeId",
	);

	const requestedStatus: unknown = body.status;
	const requestedAssigneeId: unknown = body.assigneeId;

	if (!hasStatus && !hasAssigneeId) {
		return res.status(400).json({
			status: "fail",
			message: "Provide a status, an assignee ID, or both.",
		});
	}

	if (hasStatus && !isEditableStatus(requestedStatus)) {
		return res.status(400).json({
			status: "fail",
			message: "Invalid status. Cannot proceed.",
		});
	}

	if (
		hasAssigneeId &&
		(typeof requestedAssigneeId !== "string" ||
			requestedAssigneeId.trim().length === 0)
	) {
		return res.status(400).json({
			status: "fail",
			message: "A valid assignee ID is required.",
		});
	}

	let status = hasStatus ? (requestedStatus as EditableStatus) : undefined;
	const assigneeId = hasAssigneeId
		? (requestedAssigneeId as string).trim()
		: undefined;

	if (
		assigneeId !== undefined &&
		status !== undefined &&
		status !== "assigned"
	) {
		return res.status(400).json({
			status: "fail",
			message: `assigneeId cannot be provided when changing status to ${status}.`,
		});
	}

	if (status === "assigned" && assigneeId === undefined) {
		return res.status(400).json({
			status: "fail",
			message: "An assignee ID is required when assigning a case.",
		});
	}

	const isAssignmentRole = assignmentRoles.includes(
		currentUser.role as (typeof assignmentRoles)[number],
	);
	const session = await Case.startSession();

	try {
		let updatedCase: Awaited<ReturnType<typeof Case.findOneAndUpdate>> | null =
			null;

		await session.withTransaction(async () => {
			const foundCase = await Case.findOne({ id: caseId })
				.session(session)
				.exec();
			if (!foundCase) {
				throw new ControllerError(404, "Case not found.");
			}

			let notificationConfig = {} as {
				title: string;
				body: string;
				category: string;
			};
			let notificationTargetQuery = {};

			// scenario where a case is being re-assigned without updating status
			if (status === undefined && assigneeId !== undefined) {
				const historicalAssigneeIds = foundCase.statusHistory
					.map((history) => history.assigneeId)
					.filter((id): id is string => typeof id === "string");
				notificationTargetQuery = {
					$or: [
						{ email: foundCase.applicantEmail, status: "active" },
						{ id: assigneeId, status: "active" },
						{ id: { $in: historicalAssigneeIds }, status: "active" },
					],
				};

				notificationConfig = {
					title: "Case Re-assigned",
					body: `Case ${foundCase?.trackingId} has been re-assigned to another case officer for processing`,
					category: "case.assigned",
				};

				if (!isAssignmentRole) {
					throw new ControllerError(
						403,
						"Only a super-admin, admin, or manager may assign or reassign a case.",
					);
				}

				if (
					!["payment-validated", "assigned", "accepted"].includes(
						foundCase.status,
					)
				) {
					throw new ControllerError(
						409,
						`Cannot reassign a case with status ${foundCase.status}.`,
					);
				}
			}

			if (status === "assigned") {
				notificationTargetQuery = {
					$or: [
						{ email: foundCase.applicantEmail, status: "active" },
						{ id: assigneeId, status: "active" },
					],
				};

				notificationConfig = {
					title: "Case Assigned",
					body: `Case ${foundCase?.trackingId} has been assigned to a case officer for processing`,
					category: "case.assigned",
				};

				if (foundCase.status === "suspended") {
					if (currentUser.role !== "super-admin") {
						throw new ControllerError(
							403,
							"Only a super-admin may reassign a suspended case.",
						);
					}
				} else {
					if (
						!["payment-validated", "assigned", "accepted"].includes(
							foundCase.status,
						)
					) {
						throw new ControllerError(
							409,
							`Cannot assign a case with status ${foundCase.status}.`,
						);
					}

					if (!isAssignmentRole) {
						throw new ControllerError(
							403,
							"Only a super-admin, admin, or manager may assign or reassign a case.",
						);
					}
				}

				const foundStaffMember = await User.findOne({ id: assigneeId })
					.session(session)
					.exec();

				if (!foundStaffMember) {
					throw new ControllerError(404, "Staff member not found.");
				}
			}

			if (status === "accepted") {
				notificationTargetQuery = {
					$or: [{ email: foundCase.applicantEmail, status: "active" }],
				};

				notificationConfig = {
					title: "Case Accepted",
					body: `Your case with tracking ID - ${foundCase?.trackingId} has been accepted by a case officer`,
					category: "case.accepted",
				};

				if (foundCase.status !== "assigned") {
					throw new ControllerError(
						409,
						`A case can only be accepted when its status is assigned. Current status: ${foundCase.status}.`,
					);
				}

				if (foundCase.assigneeId !== currentUser.id) {
					throw new ControllerError(
						403,
						"Only the assigned staff member may accept responsibility for the case.",
					);
				}
			}

			if (status === "closed") {
				notificationTargetQuery = {
					$or: [{ email: foundCase.applicantEmail, status: "active" }],
				};

				notificationConfig = {
					title: "Case Closed",
					body: `Your case - ${foundCase?.trackingId} has been successfully completed and closed. Log in to PropertyIntel to review the case report`,
					category: "case.closed",
				};

				if (foundCase.status !== "under-review") {
					throw new ControllerError(
						409,
						`A case can only be closed when its status is under-review. Current status: ${foundCase.status}.`,
					);
				}

				if (currentUser.role !== "super-admin") {
					throw new ControllerError(
						403,
						"Only a super-admin may close a case.",
					);
				}
			}

			if (status === "disputed") {
				notificationTargetQuery = {
					$or: [
						{ email: foundCase.applicantEmail, status: "active" },
						{ type: "staff", role: "super-admin", status: "active" },
					],
				};

				notificationConfig = {
					title: "Case Disputed",
					body: `Case - ${foundCase?.trackingId} has been disputed and is pending further review`,
					category: "case.disputed",
				};

				if (foundCase.status !== "closed") {
					throw new ControllerError(
						409,
						`A case with status ${foundCase.status} cannot be disputed.`,
					);
				}

				const openDispute = await Dispute.findOne({
					caseId,
					status: "open",
				})
					.session(session)
					.exec();

				if (!openDispute) {
					throw new ControllerError(
						409,
						"No open dispute exists for this case.",
					);
				}

				// include assigned staff manager's id to condition when we have that set up
				if (foundCase.assigneeId !== currentUser.id) {
					throw new ControllerError(
						403,
						"Only the assigned staff member may accept the dispute.",
					);
				}
			}

			if (status === "pending-information") {
				notificationTargetQuery = {
					$or: [{ email: foundCase.applicantEmail, status: "active" }],
				};

				if (foundCase.status === "accepted") {
					notificationConfig = {
						title: "Additional Information Required",
						body: `Further information is required to proceed with your case - ${foundCase?.trackingId}. Please log in to PropertyIntel to review the request and provide the necessary details`,
						category: "case.pending-information",
					};
				} else {
					notificationConfig = {
						title: "Conversation Closed",
						body: `Thank you for providing further information required to proceed with your case - ${foundCase?.trackingId}`,
						category: "case.accepted",
					};
				}

				if (!["accepted", "pending-information"].includes(foundCase.status)) {
					throw new ControllerError(
						409,
						`Cannot open or close conversation on case with status ${foundCase.status}.`,
					);
				}

				// include assigned staff manager's id to condition when we have that set up
				if (foundCase.assigneeId !== currentUser.id) {
					throw new ControllerError(
						403,
						"Only the assigned staff member may open or close a conversation for the case.",
					);
				}

				// the idea is to toggle the status back to the previous status if the case is already in pending-information and the user tries to sends status of pending-information again.
				if (
					foundCase.status === "pending-information" &&
					status === "pending-information"
				) {
					status = foundCase.statusHistory[foundCase.statusHistory.length - 2]
						?.status as EditableStatus;
				}
			}

			const isOpeningConversation =
				requestedStatus === "pending-information" &&
				foundCase.status === "accepted";

			const isClosingConversation =
				requestedStatus === "pending-information" &&
				foundCase.status === "pending-information";

			const updateOperation = {
				$set: {
					...(status !== undefined ? { status } : {}),
					...(assigneeId !== undefined ? { assigneeId } : {}),
					...(isOpeningConversation ? { "conversation.status": "open" } : {}),
					...(isClosingConversation ? { "conversation.status": "closed" } : {}),
				},
				$push: {
					statusHistory: {
						status: status ?? foundCase.status,
						changedAt: new Date(),
						assigneeId: assigneeId ?? currentUser.id,
					},
				},
			};

			const caseQuery = {
				id: caseId,
				status: foundCase.status,
				assigneeId: foundCase.assigneeId,
			};

			updatedCase = await Case.findOneAndUpdate(caseQuery, updateOperation, {
				session,
				returnDocument: "after",
				runValidators: true,
			}).exec();

			if (!updatedCase) {
				throw new ControllerError(
					409,
					"The case changed before the update could be applied. Reload it and try again.",
				);
			}

			if (status === "disputed") {
				const acceptedDispute = await Dispute.findOneAndUpdate(
					{ caseId, status: "open" },
					{ $set: { status: "accepted" } },
					{
						session,
						returnDocument: "after",
						runValidators: true,
					},
				).exec();

				if (!acceptedDispute) {
					throw new ControllerError(
						409,
						"The open dispute changed before it could be accepted. Reload and try again.",
					);
				}
			}

			if (status === "closed") {
				const templateConfig = {
					customerName: foundCase.applicantName,
					trackingId: foundCase.trackingId,
					status,
				};
				const html = caseClosureNotificationTemplate(templateConfig);
				const attachments = (foundCase.inquiryReport ?? [])
					.filter(
						(url): url is string => typeof url === "string" && url.length > 0,
					)
					.map((url, index) => ({
						path: url,
						filename: `${foundCase.trackingId}-Inquiry-Report-${index + 1}${getFileExtension(url)}`,
					}));
				const mailConfig = {
					email: foundCase.applicantEmail,
					html,
					subject: `Inquiry Completed, Case Closed`,
					attachments,
				};
				await sendEmail(mailConfig);
			}

			// include assigned staff manager's id to condition when we have that set up
			const notificationTargetUsers = await User.find(notificationTargetQuery)
				.select("id email -_id")
				.session(session);

			if (notificationTargetUsers.length > 0) {
				const notificationTargetDevices = await Device.find({
					user: {
						$in: notificationTargetUsers.map((user) => user.id),
					},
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
							title: notificationConfig.title,
							body: notificationConfig.body,
							data: {
								caseId: foundCase?.id,
								notificationId,
								category: notificationConfig.category,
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
							title: notificationConfig.title,
							message: notificationConfig.body,
							data: { caseId: foundCase.id, notificationId },
							category: notificationConfig.category,
							status: notificationStatus,
						}),
					);
				}
				await Notification.insertMany(notifications, { session });
			}
		});

		return res.status(200).json({
			status: "success",
			message: "Case updated successfully.",
			data: updatedCase,
		});
	} catch (error) {
		if (error instanceof ControllerError) {
			return res.status(error.statusCode).json({
				status: "fail",
				message: error.message,
			});
		}

		console.error(error);
		return res.status(500).json({
			status: "fail",
			message:
				"Server encountered an issue while updating this case. Please retry.",
		});
	} finally {
		await session.endSession();
	}
};

export default updateCase;
