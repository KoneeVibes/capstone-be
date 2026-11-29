import type { Request, Response } from "express";
import Device from "../../model/device.ts";
import validateRequiredFields from "../../validator/fieldValidator.ts";

// This would ideally be a database/redis store for storing blacklisted tokens.
const tokenBlacklist = new Set();

const signOutUser = async (req: Request, res: Response) => {
	try {
		const { user } = req as Request & { user?: { id: string } };
		const { firebaseInstallationId } = req.body || {};
		// ensure that only authenticated users can log out
		if (!user)
			return res.status(401).json({
				status: "fail",
				message: "Unauthorized action. Please sign up/log in.",
			});

		const validationResult = validateRequiredFields({ firebaseInstallationId });
		if (!validationResult.valid) {
			return res.status(400).json({
				status: "fail",
				message: `Cannot proceed: Missing ${validationResult.missingField}`,
			});
		}
		const authHeader = req.headers.authorization;
		const token = authHeader?.split(" ")[1];
		if (token) tokenBlacklist.add(token);

		const device = await Device.findOneAndUpdate(
			{ firebaseInstallationId, user: user.id },
			{ $set: { status: "inactive" } },
			{ returnDocument: "after", runValidators: true },
		);
		if (!device) {
			return res.status(404).json({
				status: "fail",
				message: "Device registration not found.",
			});
		}

		res.status(200).json({
			status: "success",
			message: "Logged out successfully",
		});
	} catch (error) {
		return res.status(500).json({
			status: "fail",
			message: "Server encountered an error. Please try again.",
		});
	}
};

export { tokenBlacklist, signOutUser };
