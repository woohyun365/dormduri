import type { Provider } from '@nestjs/common';
import { CurrentUserNicknameCheckAdmissionService } from '../current-user/current-user-nickname-check-admission.service.js';
import { CurrentUserNicknameCheckQuery } from '../current-user/current-user-nickname-check.query.js';
import { CurrentUserProfileBasicsService } from '../current-user/current-user-profile-basics.service.js';
import { CurrentUserService } from '../current-user/current-user.service.js';
import { ReplacedNicknamePolicy } from '../identity/display/replaced-nickname-policy.service.js';

export const PROFILES_PROVIDERS: Provider[] = [
  CurrentUserService,
  CurrentUserProfileBasicsService,
  CurrentUserNicknameCheckQuery,
  CurrentUserNicknameCheckAdmissionService,
  ReplacedNicknamePolicy,
];
