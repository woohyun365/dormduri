// Public entry of the notification inbox: its page, the window under the bell, and the model their controllers
// (src/notifications) map the answers with.
export { type MarkAllState } from './components/NotificationRows';
export {
  NotificationsScreen,
  type InboxAnnouncement,
  type InboxList,
  type InboxTab,
} from './components/NotificationsScreen';
export { NotificationWindowScreen } from './components/NotificationWindowScreen';
export { notificationCopy, notificationSentence } from './model/notificationCopy';
export { toNotificationRow } from './model/notificationRows';
