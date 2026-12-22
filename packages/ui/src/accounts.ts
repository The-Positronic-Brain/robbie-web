/**
 * Every call about accounts, people and shared spaces, in one place (core ADR 0026).
 */
import { login, setupAccount, type RobbieClient, type RobbieServer } from '@robbie-brain/sdk';
import type { OrganizationRole, SpaceRole } from './access';

export const signInWithPassword = (server: RobbieServer, username: string, password: string) =>
  login(server, { username, password });

export const signInWithSetupCode = (server: RobbieServer, code: string, password: string) =>
  setupAccount(server, { code, password });

export const endSession = (client: RobbieClient) => client.logout();

export const changePassword = (client: RobbieClient, current: string, next: string) =>
  client.changePassword({ current_password: current, new_password: next });

// People, for an owner or admin of the organization.
export const managedPeople = (client: RobbieClient) => client.managedPeople();
export const createPerson = (
  client: RobbieClient,
  person: { display_name: string; username: string; role: OrganizationRole },
) => client.createPerson(person);
export const updatePerson = (
  client: RobbieClient,
  userId: string,
  patch: { role?: OrganizationRole; disabled?: boolean },
) => client.updatePerson(userId, patch);
export const issueSetupCode = (client: RobbieClient, userId: string) =>
  client.issueSetupCode(userId);

// Organizations: the shared spaces.
export const invitablePeople = (client: RobbieClient) => client.people();
export const createSpace = (client: RobbieClient, name: string) =>
  client.createSpace({ name, kind: 'project' });
export const spaceMembers = (client: RobbieClient, spaceId: string) => client.spaceMembers(spaceId);
export const inviteByUsername = (
  client: RobbieClient,
  spaceId: string,
  username: string,
  role: SpaceRole,
) =>
  client.addSpaceMember(spaceId, { username, role } as unknown as Parameters<
    RobbieClient['addSpaceMember']
  >[1]); // Drop the cast when the published SDK takes `username`.
export const setMemberRole = (
  client: RobbieClient,
  spaceId: string,
  userId: string,
  role: SpaceRole,
) => client.setSpaceMemberRole(spaceId, userId, role);
export const removeMember = (client: RobbieClient, spaceId: string, userId: string) =>
  client.removeSpaceMember(spaceId, userId);
export const leaveSpace = (client: RobbieClient, spaceId: string) => client.leaveSpace(spaceId);
