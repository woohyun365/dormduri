import { Injectable } from '@nestjs/common';
import type { Campus, Gender } from '@repo/database/enums';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import { RequiredPort } from '../../platform/composition/required-port.js';

export interface CurrentUserSeasonStatusInput {
  user: {
    id: string;
    emailVerifiedAt: Date | null;
    gender: Gender;
    campus: Campus;
    deletedAt?: Date | null;
  };
  now: Date;
}

/** The season and matching part of the current-user screen. Profiles adds the account part and the identity edit reasons. */
export interface CurrentUserSeasonStatus extends Pick<
  CurrentUserResponse,
  'seasonProfile' | 'selection' | 'serviceState'
> {
  activeMatch: CurrentUserResponse['match']['activeMatch'];
  identityLockedBySeason: boolean;
  capabilities: Omit<
    CurrentUserResponse['capabilities'],
    | 'canEditDisplayIdentity'
    | 'displayIdentityEditUnavailableReasons'
    | 'canEditAcademicIdentity'
    | 'academicIdentityEditUnavailableReasons'
  >;
}

export interface CurrentUserSeasonStatusPort {
  getCurrentUserSeasonStatus(input: CurrentUserSeasonStatusInput): Promise<CurrentUserSeasonStatus>;
}

@Injectable()
export class CurrentUserSeasonStatusRegistry
  extends RequiredPort<CurrentUserSeasonStatusPort>
  implements CurrentUserSeasonStatusPort
{
  getCurrentUserSeasonStatus(input: CurrentUserSeasonStatusInput) {
    return this.implementation.getCurrentUserSeasonStatus(input);
  }
}
