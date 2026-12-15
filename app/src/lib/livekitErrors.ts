import { MediaDeviceFailure } from 'livekit-client'
import { deviceErrorFromName, type DeviceIssue } from './mediaErrors'

/** Generic device-permission mapping lives in mediaErrors.ts (provider-neutral). */
export { describeDeviceError, type DeviceIssue } from './mediaErrors'

export function describeMediaDeviceFailure(
  failure: MediaDeviceFailure | undefined,
  kind: DeviceIssue['kind'] = 'camera',
): DeviceIssue {
  switch (failure) {
    case MediaDeviceFailure.PermissionDenied:
      return deviceErrorFromName('NotAllowedError', kind)!
    case MediaDeviceFailure.NotFound:
      return deviceErrorFromName('NotFoundError', kind)!
    case MediaDeviceFailure.DeviceInUse:
      return deviceErrorFromName('NotReadableError', kind)!
    default:
      return {
        title: `Could not start your ${kind === 'camera' ? 'camera' : kind === 'microphone' ? 'microphone' : 'screen share'}`,
        message: 'LiveKit could not open the device.',
        hint: 'Check that the device is connected and not used by another app, then try again.',
        kind,
        recoverable: true,
      }
  }
}

export function mediaKindToIssueKind(kind: MediaDeviceKind | undefined): DeviceIssue['kind'] {
  return kind === 'audioinput' ? 'microphone' : 'camera'
}
