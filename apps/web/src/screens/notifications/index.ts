// Public entry of the notification inbox screen and the model its controller (src/notifications) maps the answers with.
export {
  NotificationsScreen,
  type InboxAnnouncement,
  type InboxList,
  type InboxTab,
  type MarkAllState,
} from './components/NotificationsScreen';
export { notificationCopy, notificationKindLines } from './model/notificationCopy';
export { toNotificationRow } from './model/notificationRows';
