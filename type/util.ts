type EmailAttachment =
	| {
			path: string;
			filename: string;
	  }
	| {
			content: Buffer | Uint8Array | string;
			filename: string;
	  };

export type emailConfig = {
	email: string;
	subject: string;
	text?: string;
	html?: string;
	attachments?: EmailAttachment[];
};

export type SendNotificationArgs = {
	title: string;
	body: string;
	data?: Record<string, string>;
	installationId?: string | string[];
};

export type SendNotificationResult = {
	successCount: number;
	failureCount: number;
	responses: {
		installationId: string;
		success: boolean;
		messageId?: string;
		errorCode?: string;
		errorMessage?: string;
	}[];
};
