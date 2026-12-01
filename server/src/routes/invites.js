import { Router } from 'express';
import {
  joinInviteController,
  validateInviteController,
} from '../controllers/inviteController.js';

export const invitesRouter = Router();

invitesRouter.get('/:token', validateInviteController);
invitesRouter.post('/:token/join', joinInviteController);
