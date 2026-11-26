import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import "dotenv/config";

const APP_NAME = "property-intel";

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
	throw new Error("GOOGLE_APPLICATION_CREDENTIALS is not set");
}

const messenger =
	getApps().find((app) => app.name === APP_NAME) ??
	initializeApp(
		{
			credential: applicationDefault(),
		},
		APP_NAME,
	);

const messaging = getMessaging(messenger);

export { messaging, messenger };
