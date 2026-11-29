/**
 * @openapi
 * tags:
 *   - name: Notification
 *     description: Retrieve and update notifications belonging to the authenticated user.
 */

/**
 * @openapi
 * components:
 *   schemas:
 *     NotificationRecord:
 *       type: object
 *       required:
 *         - id
 *         - recipient
 *         - title
 *         - message
 *         - data
 *         - category
 *         - status
 *         - createdAt
 *         - updatedAt
 *       properties:
 *         id:
 *           type: string
 *           description: Notification's custom ID.
 *           example: 96f93aec-845e-46a8-b95c-d11e6c473a62
 *         recipient:
 *           type: string
 *           description: Full name of the notification recipient.
 *           example: Ada Okafor
 *         title:
 *           type: string
 *           example: Payment Confirmed
 *         message:
 *           type: string
 *           example: Payment for case PI-2026-0001 has been successfully validated.
 *         data:
 *           type: object
 *           additionalProperties: true
 *           example:
 *             caseId: CASE-123
 *         category:
 *           type: string
 *           enum:
 *             - case.payment-validated
 *             - case.disputed
 *             - case.assigned
 *             - case.accepted
 *             - case.pending-information
 *             - case.under-review
 *             - case.closed
 *             - case.suspended
 *             - dispute.rejected
 *           example: case.payment-validated
 *         status:
 *           type: string
 *           enum:
 *             - pending
 *             - sent
 *             - opened
 *             - failed
 *             - partial
 *           example: sent
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     NotificationListResponse:
 *       type: object
 *       required:
 *         - status
 *         - message
 *         - data
 *         - meta
 *       properties:
 *         status:
 *           type: string
 *           example: success
 *         message:
 *           type: string
 *           example: Notifications retrieved successfully.
 *         data:
 *           type: array
 *           items:
 *             $ref: "#/components/schemas/NotificationRecord"
 *         meta:
 *           type: object
 *           required:
 *             - page
 *             - perPage
 *             - total
 *             - totalPages
 *           properties:
 *             page:
 *               type: integer
 *               example: 1
 *             perPage:
 *               type: integer
 *               example: 10
 *             total:
 *               type: integer
 *               example: 24
 *             totalPages:
 *               type: integer
 *               example: 3
 *
 *     NotificationSingleResponse:
 *       type: object
 *       required:
 *         - status
 *         - message
 *         - data
 *       properties:
 *         status:
 *           type: string
 *           example: success
 *         message:
 *           type: string
 *           example: Notification retrieved and marked as opened.
 *         data:
 *           $ref: "#/components/schemas/NotificationRecord"
 *
 *     MarkAllNotificationsOpenedResponse:
 *       type: object
 *       required:
 *         - status
 *         - message
 *         - data
 *       properties:
 *         status:
 *           type: string
 *           example: success
 *         message:
 *           type: string
 *           example: All notifications marked as opened.
 *         data:
 *           type: object
 *           required:
 *             - matchedCount
 *             - modifiedCount
 *           properties:
 *             matchedCount:
 *               type: integer
 *               description: Number of the authenticated user's notifications matched.
 *               example: 8
 *             modifiedCount:
 *               type: integer
 *               description: Number of notifications changed to opened. Already-opened notifications are not counted as modified.
 *               example: 5
 */

/**
 * @openapi
 * /api/v1/notification:
 *   get:
 *     tags:
 *       - Notification
 *     summary: Retrieve the authenticated user's notifications
 *     description: Returns the authenticated user's notifications, newest first. The recipient field contains the user's full name. An optional status filter can be applied.
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *         description: Page number.
 *       - in: query
 *         name: perPage
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 10
 *         description: Number of notifications per page.
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum:
 *             - pending
 *             - sent
 *             - opened
 *             - failed
 *             - partial
 *         description: Optional notification status filter.
 *     responses:
 *       200:
 *         description: Notifications retrieved. An empty result is returned as an empty data array.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/NotificationListResponse"
 *       400:
 *         description: Invalid page, perPage, or status query parameter.
 *       401:
 *         description: Request is not authenticated.
 *       404:
 *         description: Authenticated user record was not found.
 *       500:
 *         description: Server error while retrieving notifications.
 *
 * /api/v1/notification/{id}:
 *   get:
 *     tags:
 *       - Notification
 *     summary: Retrieve one notification and mark it as opened
 *     description: Retrieves a notification belonging to the authenticated user and updates its status to opened.
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Notification's custom ID.
 *     responses:
 *       200:
 *         description: Notification retrieved and marked as opened.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/NotificationSingleResponse"
 *       400:
 *         description: Notification ID is missing.
 *       401:
 *         description: Request is not authenticated.
 *       404:
 *         description: Notification does not exist or does not belong to the authenticated user.
 *       500:
 *         description: Server error while retrieving the notification.
 *
 * /api/v1/notification/mark-as-opened:
 *   patch:
 *     tags:
 *       - Notification
 *     summary: Mark all of the authenticated user's notifications as opened
 *     description: Updates all notifications belonging to the authenticated user to opened.
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: The user's notifications were marked as opened.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/MarkAllNotificationsOpenedResponse"
 *       401:
 *         description: Request is not authenticated.
 *       500:
 *         description: Server error while updating notifications.
 */
