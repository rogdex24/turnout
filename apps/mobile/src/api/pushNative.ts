import type { PushChannel } from "@turnout/contract/app/notices";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { notifications } from "@/copy/notifications";
import { LEAVE_NOTICE } from "@/model/notificationRoute";
import type { ReminderNative } from "./leaveTimes";
import type { PushNative, PushPermission } from "./notifications";

function toPermission(response: Notifications.NotificationPermissionsStatus): PushPermission {
  return {
    status: response.granted ? "granted" : response.status === Notifications.PermissionStatus.DENIED ? "denied" : "undetermined",
    canAskAgain: response.canAskAgain,
  };
}

/** One reminder per event, so a new time takes the old one's place. */
const reminderId = (eventId: string) => `leave:${eventId}`;

/** The phone's notification service: permission, the Expo token, the Android channels and the reminders to leave. Jest swaps this module for a fake. */
export const nativePush: PushNative & ReminderNative = {
  platform: Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "other",
  async permission() {
    return toPermission(await Notifications.getPermissionsAsync());
  },
  async requestPermission() {
    return toPermission(await Notifications.requestPermissionsAsync());
  },
  async expoToken() {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const { data } = await Notifications.getExpoPushTokenAsync(typeof projectId === "string" ? { projectId } : undefined);
    return data;
  },
  async scheduled() {
    return (await Notifications.getAllScheduledNotificationsAsync()).map(({ identifier, content }) => ({
      eventId: identifier.replace(/^leave:/, ""),
      at: Number(content.data?.at),
      title: content.title ?? "",
      body: content.body ?? "",
    }));
  },
  async schedule({ eventId, at, title, body }) {
    await Notifications.scheduleNotificationAsync({
      identifier: reminderId(eventId),
      // Shaped like the server's own reminder, so a tap takes the same way to the event.
      content: { title, body, sound: true, data: { kind: "event_reminder", noticeId: LEAVE_NOTICE, planId: null, eventId, at } },
      // Android gives it within the hour after `at`: the exact minute needs a permission the app does not ask for.
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: "plans" satisfies PushChannel },
    });
  },
  async cancel(eventId) {
    await Notifications.cancelScheduledNotificationAsync(reminderId(eventId));
  },
  onTap(handler) {
    // The tap that started the app was handled before the listener existed, so it is read once and cleared.
    const first = Notifications.getLastNotificationResponse();
    if (first) {
      Notifications.clearLastNotificationResponse();
      handler(first.notification.request.content.data);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      handler(response.notification.request.content.data);
    });
    return () => subscription.remove();
  },
  onTokenChange(listener) {
    const subscription = Notifications.addPushTokenListener(() => listener());
    return () => subscription.remove();
  },
  setForegroundHandler(decide) {
    Notifications.setNotificationHandler({ handleNotification: (notification) => decide(notification.request.content.data) });
  },
  async setUpChannels() {
    if (Platform.OS !== "android") return;
    const { channels } = notifications;
    // One entry per contract channel, so the server never names a channel the phone lacks. `plans` is the default for pushes
    // that name no channel, so it is made first.
    const setup: Record<PushChannel, { copy: { name: string; description: string }; importance: Notifications.AndroidImportance }> = {
      plans: { copy: channels.plans, importance: Notifications.AndroidImportance.DEFAULT },
      "show-day": { copy: channels.showDay, importance: Notifications.AndroidImportance.HIGH },
      thread: { copy: channels.thread, importance: Notifications.AndroidImportance.DEFAULT },
    };
    for (const [id, { copy, importance }] of Object.entries(setup)) {
      await Notifications.setNotificationChannelAsync(id, { name: copy.name, description: copy.description, importance });
    }
  },
};

/** Takes every notification off the lock screen, the ones still to come too, and the badge off the icon. They name events, so sign-out does not leave them. */
export async function clearNotifications(): Promise<void> {
  await Promise.allSettled([
    Notifications.cancelAllScheduledNotificationsAsync(),
    Notifications.dismissAllNotificationsAsync(),
    Notifications.setBadgeCountAsync(0),
  ]);
}
