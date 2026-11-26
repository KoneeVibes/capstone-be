import Device from "../../../model/device.ts";
import type {
	SendNotificationArgs,
	SendNotificationResult,
} from "../../../type/util.ts";
import { messaging } from "./config.ts";

const sendNotification = async ({
	installationId,
	title,
	body,
	data = {},
}: SendNotificationArgs): Promise<SendNotificationResult> => {
	const installationIds = installationId
		? Array.isArray(installationId)
			? installationId
			: [installationId]
		: (
				await Device.find({ status: "active" }).select(
					"firebaseInstallationId -_id",
				)
			).map((device) => device.firebaseInstallationId);

	const uniqueIds = [...new Set(installationIds)];
	if (uniqueIds.length === 0) {
		return { successCount: 0, failureCount: 0, responses: [] };
	}

	const responses: SendNotificationResult["responses"] = [];

	for (let start = 0; start < uniqueIds.length; start += 500) {
		const batchIds = uniqueIds.slice(start, start + 500);

		const batch = await messaging.sendEachForMulticast({
			fids: batchIds,
			notification: { title, body },
			data,
		});

		batch.responses.forEach((result, index) => {
			responses.push({
				installationId: batchIds[index],
				success: result.success,
				...(result.messageId ? { messageId: result.messageId } : {}),
				...(result.error
					? {
							errorCode: result.error.code,
							errorMessage: result.error.message,
						}
					: {}),
			});
		});
	}

	return {
		successCount: responses.filter((result) => result.success).length,
		failureCount:
			responses.length - responses.filter((result) => result.success).length,
		responses,
	};
};

export default sendNotification;
