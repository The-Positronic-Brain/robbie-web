/**
 * Moving a mission to another organization.
 *
 * TODO(SDK 0.1.8): call `client.missionMove` and `client.moveMission`, and drop this file.
 */
import type { RobbieClient } from '@robbie-brain/sdk';
import { request } from './deletion-api.ts';

export interface MoveEffect {
  can_move: boolean;
  notes_unlinked: number;
  claims_unlinked: number;
  entities_unlinked: number;
  questions: number;
  decisions: number;
}

const path = (missionId: string) => `/v1/missions/${encodeURIComponent(missionId)}/move`;

/** Without `to`, only `can_move` is answered. */
export const missionMove = (client: RobbieClient, missionId: string, to?: string) =>
  request<MoveEffect>(
    client,
    'GET',
    `${path(missionId)}${to ? `?to=${encodeURIComponent(to)}` : ''}`,
  );

export const moveMission = (client: RobbieClient, missionId: string, to: string, version: number) =>
  request<{ space_id: string; version: number }>(client, 'POST', path(missionId), {
    to_space_id: to,
    expected_version: version,
  });
