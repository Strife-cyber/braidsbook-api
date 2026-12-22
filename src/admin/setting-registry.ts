import {
  autoCompleteHours,
  nudgeMinutes,
  reminderHours,
  unansweredPenalty,
} from '../booking/reservation-jobs.js';
import { searchSettings } from '../booking/search/search-plan.js';
import { maxUploadBytes } from '../files/file.contracts.js';
import { loyaltyPoints } from '../marketing/loyalty-points.service.js';
import { quietHours } from '../notifications/quiet-hours.service.js';
import { profileReminderPace } from '../professionals/profile-reminder.service.js';
import {
  FALLBACK_LIMITS,
  limitSchema,
  RATE_LIMIT_POLICIES,
  settingKey,
} from '../rate-limit/rate-limit.policies.js';
import { invitationDays } from '../salon-team/invitation.service.js';
import type { Setting } from '../settings/settings.service.js';
import { minCityHairdressers } from '../website/city.contracts.js';
import { contactAddress } from '../website/contact.contracts.js';

// Every setting an administrator may change. A test fails when one is missing here.
export const SETTINGS: Setting<unknown>[] = [
  autoCompleteHours,
  contactAddress,
  invitationDays,
  loyaltyPoints,
  maxUploadBytes,
  minCityHairdressers,
  nudgeMinutes,
  profileReminderPace,
  quietHours,
  reminderHours,
  searchSettings,
  unansweredPenalty,
  ...RATE_LIMIT_POLICIES.map((policy) => ({
    key: settingKey(policy),
    value: limitSchema,
    fallback: FALLBACK_LIMITS[policy],
  })),
];
