import type { Commitment, Consequence, FeedMessage, InviteCode, Meeting, Member, RoleAssignment } from '../types';

export const seedMembers: Member[] = [
  { id: 'm-admin', email: 'admin@demo.local', displayName: 'Admin Arlo', isAdmin: true },
  { id: 'm-scribe', email: 'scribe@demo.local', displayName: 'Scribe Sam', isAdmin: false },
  { id: 'm-schmuck', email: 'schmuck@demo.local', displayName: 'Schmuck Sue', isAdmin: false },
  { id: 'm-leader', email: 'leader@demo.local', displayName: 'Leader Lee', isAdmin: false },
  { id: 'm-alice', email: 'alice@demo.local', displayName: 'Alice', isAdmin: false },
  { id: 'm-bob', email: 'bob@demo.local', displayName: 'Bob', isAdmin: false },
];

export const seedRoles: RoleAssignment[] = [
  { id: 'r1', role: 'Scribe', memberId: 'm-scribe', assignedBy: 'm-admin', assignedAt: '2026-11-01T09:00:00Z' },
  { id: 'r2', role: 'Schmuck', memberId: 'm-schmuck', assignedBy: 'm-admin', assignedAt: '2026-11-01T09:00:00Z' },
  { id: 'r3', role: 'Leader', memberId: 'm-leader', assignedBy: 'm-admin', assignedAt: '2026-11-01T09:00:00Z' },
];

export const seedCommitments: Commitment[] = [
  { id: 'c1', memberId: 'm-alice', text: 'Post meeting notes within 24h', status: 'NOT_DONE', createdBy: 'm-scribe', createdAt: '2026-12-01T09:00:00Z', meetingId: null, committed: false },
  { id: 'c2', memberId: 'm-bob', text: 'Review budget sheet', status: 'UNMARKED', createdBy: 'm-bob', createdAt: '2026-12-03T09:00:00Z', meetingId: null, committed: false },
  { id: 'c3', memberId: 'm-alice', text: 'Book the room for January', status: 'DONE', createdBy: 'm-alice', createdAt: '2026-11-20T09:00:00Z', meetingId: null, committed: true },
];

export const seedConsequences: Consequence[] = [
  { id: 'sq1', memberId: 'm-alice', consequenceText: 'Bring pastries to next meeting', causeText: null, status: 'NOT_DONE', parentCommitmentId: 'c1', parentConsequenceId: null, createdBy: 'm-scribe', createdAt: '2026-12-02T09:00:00Z', meetingId: null, committed: false },
  { id: 'sq2', memberId: 'm-bob', consequenceText: 'Take minutes', causeText: 'Missed the data entry deadline', status: 'UNMARKED', parentCommitmentId: null, parentConsequenceId: null, createdBy: 'm-schmuck', createdAt: '2026-12-04T09:00:00Z', meetingId: null, committed: false },
];

export const seedFeed: FeedMessage[] = [
  { id: 'f1', authorId: 'm-scribe', kind: 'COMMITMENT', meetingId: null, createdAt: '2026-12-01T09:00:00Z', commitmentIds: ['c1'], consequenceIds: [] },
  { id: 'f2', authorId: 'm-scribe', kind: 'CONSEQUENCE', meetingId: null, createdAt: '2026-12-02T09:00:00Z', commitmentIds: [], consequenceIds: ['sq1'] },
  { id: 'f3', authorId: 'm-bob', kind: 'COMMITMENT', meetingId: null, createdAt: '2026-12-03T09:00:00Z', commitmentIds: ['c2'], consequenceIds: [] },
  { id: 'f4', authorId: 'm-schmuck', kind: 'CONSEQUENCE', meetingId: null, createdAt: '2026-12-04T09:00:00Z', commitmentIds: [], consequenceIds: ['sq2'] },
];

export const seedMeetings: Meeting[] = [];

export const seedCodes: InviteCode[] = [];
