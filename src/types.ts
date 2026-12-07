export type Status = 'UNMARKED' | 'DONE' | 'NOT_DONE';

export interface Member {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
}

export type Role = 'Scribe' | 'Schmuck' | 'Leader';

export interface RoleAssignment {
  id: string;
  role: Role;
  memberId: string;
  assignedBy: string;
  assignedAt: string;
}

export interface Commitment {
  id: string;
  memberId: string; // assignee
  text: string;
  status: Status;
  createdBy: string;
  createdAt: string;
  meetingId: string | null;
  committed: boolean;
}

export interface Consequence {
  id: string;
  memberId: string; // assignee
  consequenceText: string;
  causeText: string | null; // non-null iff standalone
  status: Status;
  parentCommitmentId: string | null;
  parentConsequenceId: string | null;
  createdBy: string;
  createdAt: string;
  meetingId: string | null;
  committed: boolean;
}

export type MeetingStatus = 'OPEN' | 'FINISHED' | 'UNDONE' | 'FORCE_DISCARDED';

export interface Meeting {
  id: string;
  openerId: string;
  status: MeetingStatus;
  openedAt: string;
  closedAt: string | null;
  flippedCommitmentIds: string[];
  flippedConsequenceIds: string[];
}

export type FeedKind = 'COMMITMENT' | 'CONSEQUENCE' | 'MEETING';

export interface FeedMessage {
  id: string;
  authorId: string;
  kind: FeedKind;
  meetingId: string | null;
  createdAt: string;
  commitmentIds: string[];
  consequenceIds: string[];
}

export interface InviteCode {
  id: string;
  plain?: string; // only in demo store; real backend stores hash
  createdBy: string;
  createdAt: string;
  expiresAt: string;
}

export interface DraftConsequence {
  id: string; // temp id
  parentCommitmentId: string | null;
  parentConsequenceId: string | null;
  consequenceText: string;
  causeText: string | null;
  memberId: string;
}

export interface MeetingDraft {
  meetingId: string;
  openerId: string;
  snapshotCommitmentIds: string[];
  snapshotConsequenceIds: string[];
  // resolutions: for each snapshot item, either a draft consequence id or 'DONE'
  resolutions: Record<string, { type: 'CONSEQUENCE'; draftId: string } | { type: 'DONE' }>;
  draftConsequences: DraftConsequence[];
  standaloneConsequences: DraftConsequence[];
  newCommitments: Record<string, string[]>; // memberId -> texts
  screen: 1 | 2;
}
