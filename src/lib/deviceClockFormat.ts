import { getCalendars } from 'expo-localization';

import type { DeviceClockFormat } from './dates';

/** The phone's locale and its 12/24-hour setting, read each time: the user may change them. */
export function deviceClockFormat(): DeviceClockFormat {
  return { uses24HourClock: getCalendars()[0]?.uses24hourClock ?? null };
}
