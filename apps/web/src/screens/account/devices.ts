// Public entry of the device list (/account/devices): its controller (src/auth/flows/account-devices) imports only
// this file.
export {
  DevicesScreen,
  type DevicesNotice,
  type DevicesScreenProps,
  type OthersQuestion,
} from './components/DevicesScreen';
export {
  mapDeviceLogoutRefusal,
  mapOthersLogoutRefusal,
  type DeviceList,
  type DeviceLogoutFailure,
  type OthersLogoutFailure,
} from './model/devices';
export { devicesCopy } from './model/devicesCopy';
