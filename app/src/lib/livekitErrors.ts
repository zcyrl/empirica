import { MediaDeviceFailure } from 'livekit-client'

export interface DeviceIssue {
  title: string
  message: string
  hint: string
  kind: 'camera' | 'microphone' | 'screen'
  recoverable: boolean
}

const kindLabel = (kind: DeviceIssue['kind']) =>
  kind === 'camera' ? 'camera' : kind === 'microphone' ? 'microphone' : 'screen share'

function fromName(name: string, kind: DeviceIssue['kind']): DeviceIssue | null {
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        title: `${kindLabel(kind)} permission blocked`,
        message: `Your browser did not allow access to the ${kindLabel(kind)}.`,
        hint:
          kind === 'screen'
            ? 'Click the screen-share button again and choose a window or tab in the picker.'
            : `Open the site settings in your browser (the padlock icon in the address bar) and allow ${kindLabel(kind)} access, then try again.`,
        kind,
        recoverable: true,
      }
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        title: `No ${kindLabel(kind)} found`,
        message: `We could not find a ${kindLabel(kind)} connected to this device.`,
        hint: 'Connect a device and try again. You can still listen to the class without one.',
        kind,
        recoverable: true,
      }
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        title: `${kindLabel(kind)} is busy`,
        message: `Another app or browser tab is using your ${kindLabel(kind)}.`,
        hint: 'Close other video-call apps or tabs that use the device, then try again.',
        kind,
        recoverable: true,
      }
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        title: `${kindLabel(kind)} settings not supported`,
        message: 'Your device cannot use the requested media settings.',
        hint: 'Try a different device from the browser settings, or switch to another browser.',
        kind,
        recoverable: true,
      }
    case 'AbortError':
      return {
        title: 'Device selection canceled',
        message: `No ${kindLabel(kind)} was selected.`,
        hint: 'Try again and choose a device when your browser asks.',
        kind,
        recoverable: true,
      }
    default:
      return null
  }
}

export function describeDeviceError(
  error: unknown,
  kind: DeviceIssue['kind'] = 'camera',
): DeviceIssue {
  if (error instanceof DOMException) {
    const issue = fromName(error.name, kind)
    if (issue) return issue
  }
  if (error && typeof error === 'object' && 'name' in error) {
    const issue = fromName(String((error as { name?: unknown }).name), kind)
    if (issue) return issue
  }
  if (error instanceof Error) {
    const issue = fromName(error.name, kind)
    if (issue) return issue
    return {
      title: `Could not start your ${kindLabel(kind)}`,
      message: error.message || 'The browser could not start the device.',
      hint: 'Check your browser permissions and try again.',
      kind,
      recoverable: true,
    }
  }
  return {
    title: `Could not start your ${kindLabel(kind)}`,
    message: 'The browser could not start the device.',
    hint: 'Check your browser permissions and try again.',
    kind,
    recoverable: true,
  }
}

export function describeMediaDeviceFailure(
  failure: MediaDeviceFailure | undefined,
  kind: DeviceIssue['kind'] = 'camera',
): DeviceIssue {
  switch (failure) {
    case MediaDeviceFailure.PermissionDenied:
      return fromName('NotAllowedError', kind)!
    case MediaDeviceFailure.NotFound:
      return fromName('NotFoundError', kind)!
    case MediaDeviceFailure.DeviceInUse:
      return fromName('NotReadableError', kind)!
    default:
      return {
        title: `Could not start your ${kindLabel(kind)}`,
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
