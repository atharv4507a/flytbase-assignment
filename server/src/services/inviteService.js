import mongoose from 'mongoose';
import { Incident, InviteLink } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { buildInviteUrl, generateSecureToken, hashToken } from '../utils/tokens.js';

export function formatInviteMetadata(invite) {
  const now = Date.now();
  const isExpired = Boolean(invite.expiresAt && invite.expiresAt.getTime() <= now);
  let status = 'ACTIVE';
  if (invite.isConsumed) {
    status = 'CONSUMED';
  } else if (invite.isRevoked) {
    status = 'REVOKED';
  } else if (isExpired) {
    status = 'EXPIRED';
  }

  return {
    id: invite._id.toString(),
    incidentId: invite.incidentId.toString(),
    label: invite.label,
    isRevoked: invite.isRevoked,
    revokedAt: invite.revokedAt,
    isConsumed: invite.isConsumed,
    consumedAt: invite.consumedAt,
    expiresAt: invite.expiresAt,
    useCount: invite.useCount,
    status,
    createdAt: invite.createdAt,
  };
}

export async function createInviteRecord({
  incidentId,
  createdByParticipantId,
  label = 'Responder Invite',
  expiresInMinutes = null,
}) {
  const rawToken = generateSecureToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt =
    typeof expiresInMinutes === 'number'
      ? new Date(Date.now() + expiresInMinutes * 60 * 1000)
      : null;

  const invite = await InviteLink.create({
    incidentId,
    createdByParticipantId,
    tokenHash,
    label,
    expiresAt,
  });

  return {
    invite: formatInviteMetadata(invite),
    inviteUrl: buildInviteUrl(rawToken),
  };
}

export async function validateInviteToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.trim().length < 16) {
    throw new AppError(404, 'Invitation link is invalid.', 'INVITE_INVALID');
  }

  const tokenHash = hashToken(rawToken.trim());
  const invite = await InviteLink.findOne({ tokenHash });
  if (!invite) {
    throw new AppError(404, 'Invitation link is invalid.', 'INVITE_NOT_FOUND');
  }

  const incident = await Incident.findById(invite.incidentId);
  if (!incident) {
    throw new AppError(404, 'Associated incident no longer exists.', 'INCIDENT_NOT_FOUND');
  }

  if (incident.status !== 'ACTIVE') {
    throw new AppError(
      410,
      'This incident has been closed and invitations are no longer active.',
      'INCIDENT_CLOSED',
    );
  }

  if (invite.isRevoked) {
    throw new AppError(410, 'This invitation link has been revoked.', 'INVITE_REVOKED');
  }

  if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
    throw new AppError(410, 'This invitation link has expired.', 'INVITE_EXPIRED');
  }

  if (invite.isConsumed) {
    throw new AppError(410, 'This invitation link has already been used.', 'INVITE_CONSUMED');
  }

  return { invite, incident };
}

export async function atomicallyClaimInvite({ rawToken, claimedAt = new Date() }) {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.trim().length < 16) {
    throw new AppError(404, 'Invitation link is invalid.', 'INVITE_INVALID');
  }

  const tokenHash = hashToken(rawToken.trim());
  const claimedInvite = await InviteLink.findOneAndUpdate(
    {
      tokenHash,
      isRevoked: false,
      isConsumed: false,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: claimedAt } }],
    },
    {
      $set: { isConsumed: true, consumedAt: claimedAt },
      $inc: { useCount: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!claimedInvite) {
    const invite = await InviteLink.findOne({ tokenHash });
    if (!invite) {
      throw new AppError(404, 'Invitation link has not been found.', 'INVITE_NOT_FOUND');
    }
    if (invite.isConsumed) {
      throw new AppError(410, 'This invitation link has already been used.', 'INVITE_CONSUMED');
    }
    if (invite.isRevoked) {
      throw new AppError(410, 'This invitation link has been revoked.', 'INVITE_REVOKED');
    }
    if (invite.expiresAt && invite.expiresAt.getTime() <= claimedAt.getTime()) {
      throw new AppError(410, 'This invitation link has expired.', 'INVITE_EXPIRED');
    }

    const incident = await Incident.findById(invite.incidentId);
    if (!incident) {
      throw new AppError(404, 'Associated incident no longer exists.', 'INCIDENT_NOT_FOUND');
    }
    if (incident.status !== 'ACTIVE') {
      throw new AppError(
        410,
        'This incident has been closed and invitations are no longer active.',
        'INCIDENT_CLOSED',
      );
    }

    throw new AppError(409, 'This invitation link could not be claimed.', 'INVITE_CLAIM_FAILED');
  }

  const incident = await Incident.findById(claimedInvite.incidentId);
  if (!incident) {
    await releaseConsumedInvite(claimedInvite._id);
    throw new AppError(404, 'Associated incident no longer exists.', 'INCIDENT_NOT_FOUND');
  }
  if (incident.status !== 'ACTIVE') {
    await releaseConsumedInvite(claimedInvite._id);
    throw new AppError(
      410,
      'This incident has been closed and invitations are no longer active.',
      'INCIDENT_CLOSED',
    );
  }

  return { invite: claimedInvite, incident };
}

export async function releaseConsumedInvite(inviteId) {
  await InviteLink.updateOne(
    { _id: inviteId, isConsumed: true },
    { $set: { isConsumed: false, consumedAt: null, consumedByParticipantId: null }, $inc: { useCount: -1 } },
  );
}

export async function finalizeConsumedInvite(inviteId, participantId) {
  await InviteLink.updateOne(
    { _id: inviteId, isConsumed: true },
    { $set: { consumedByParticipantId: participantId } },
  );
}

export async function listInvitesForIncident(incidentId) {
  const invites = await InviteLink.find({ incidentId }).sort({ createdAt: -1 });
  return invites.map(formatInviteMetadata);
}

export async function revokeInviteRecord({ incidentId, inviteId }) {
  if (!mongoose.isValidObjectId(inviteId)) {
    throw new AppError(400, 'Invalid invite identifier.', 'INVALID_INVITE_ID');
  }

  const invite = await InviteLink.findOne({ _id: inviteId, incidentId });
  if (!invite) {
    throw new AppError(404, 'Invitation not found for this incident.', 'INVITE_NOT_FOUND');
  }

  if (!invite.isRevoked) {
    invite.isRevoked = true;
    invite.revokedAt = new Date();
    await invite.save();
  }

  return formatInviteMetadata(invite);
}

export async function revokeAllIncidentInvites(incidentId, revokedAt = new Date()) {
  const result = await InviteLink.updateMany(
    { incidentId, isRevoked: false },
    { $set: { isRevoked: true, revokedAt } },
  );
  return result.modifiedCount ?? 0;
}
