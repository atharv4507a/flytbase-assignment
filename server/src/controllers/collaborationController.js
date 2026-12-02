import { createReadStream } from 'node:fs';
import { AppError, parseWithSchema } from '../utils/errors.js';
import { mapAnnotationSchema } from '@flytbase/shared';

function serviceFor(req) {
  const service = req.app.locals.collaborationService;
  if (!service) throw new AppError(503, 'Collaboration service is unavailable.', 'COLLABORATION_UNAVAILABLE');
  return service;
}

function emitToIncident(req, event, payload) {
  req.app.locals.io?.to(`incident:${req.auth.incident._id.toString()}`).emit(event, payload);
}

export async function getCollaborationController(req, res, next) {
  try {
    const service = serviceFor(req);
    const [chatMessages, mediaAssets, annotations] = await Promise.all([
      service.listMessages({ incident: req.auth.incident, participant: req.auth.participant }),
      service.listMedia({ incident: req.auth.incident, participant: req.auth.participant }),
      service.listAnnotations({ incident: req.auth.incident, participant: req.auth.participant }),
    ]);
    res.status(200).json({ chatMessages, mediaAssets, annotations });
  } catch (error) {
    next(error);
  }
}

export async function uploadMediaController(req, res, next) {
  try {
    if (!Buffer.isBuffer(req.body)) {
      throw new AppError(400, 'Upload a single raw image or video file.', 'MEDIA_BODY_INVALID');
    }
    const mimeType = (req.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    let originalName = 'upload';
    const encodedName = req.get('x-file-name');
    if (encodedName) {
      try {
        originalName = decodeURIComponent(encodedName);
      } catch {
        throw new AppError(400, 'Invalid upload filename encoding.', 'MEDIA_NAME_INVALID');
      }
    }
    const media = await serviceFor(req).uploadMedia({
      incident: req.auth.incident,
      participant: req.auth.participant,
      mimeType,
      originalName,
      buffer: req.body,
    });
    emitToIncident(req, 'media:shared', media);
    res.status(201).json({ media });
  } catch (error) {
    next(error);
  }
}

export async function getMediaContentController(req, res, next) {
  try {
    const { asset, path } = await serviceFor(req).resolveMediaFile({
      incident: req.auth.incident,
      participant: req.auth.participant,
      mediaId: req.params.mediaId,
    });
    res.set({
      'Cache-Control': 'private, no-store',
      'Content-Type': asset.mimeType,
      'Content-Length': String(asset.sizeBytes),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(asset.originalName)}`,
      'X-Content-Type-Options': 'nosniff',
    });
    const stream = createReadStream(path);
    stream.on('error', (error) => {
      if (error.code === 'ENOENT') {
        next(new AppError(404, 'Media file is unavailable.', 'MEDIA_FILE_NOT_FOUND'));
      } else if (!res.headersSent) {
        next(error);
      } else {
        res.destroy(error);
      }
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
}

export async function createAnnotationController(req, res, next) {
  try {
    const input = parseWithSchema(mapAnnotationSchema, req.body);
    const annotation = await serviceFor(req).createAnnotation({
      incident: req.auth.incident,
      participant: req.auth.participant,
      input,
    });
    emitToIncident(req, 'annotation:created', {
      incidentId: req.auth.incident._id.toString(),
      annotation,
    });
    res.status(201).json({ annotation });
  } catch (error) {
    next(error);
  }
}

export async function removeAnnotationController(req, res, next) {
  try {
    const result = await serviceFor(req).removeAnnotation({
      incident: req.auth.incident,
      participant: req.auth.participant,
      annotationId: req.params.annotationId,
    });
    emitToIncident(req, 'annotation:removed', result);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}