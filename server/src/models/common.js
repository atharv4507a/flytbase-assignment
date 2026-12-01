export function isValidLatitude(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -180 && value <= 180;
}

export function latitudeField(required = false) {
  return {
    type: Number,
    required,
    min: -90,
    max: 90,
    validate: {
      validator: (value) => value === undefined || value === null || isValidLatitude(value),
      message: 'Latitude must be a finite number between -90 and 90.',
    },
  };
}

export function longitudeField(required = false) {
  return {
    type: Number,
    required,
    min: -180,
    max: 180,
    validate: {
      validator: (value) => value === undefined || value === null || isValidLongitude(value),
      message: 'Longitude must be a finite number between -180 and 180.',
    },
  };
}

export function createTelemetryFields() {
  return {
    lat: latitudeField(true),
    lng: longitudeField(true),
    altitudeM: {
      type: Number,
      required: true,
      min: 0,
      max: 5000,
    },
    speedMps: {
      type: Number,
      required: true,
      min: 0,
      max: 200,
    },
    headingDeg: {
      type: Number,
      required: true,
      min: 0,
      max: 360,
    },
    batteryPct: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    signalPct: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    recordedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
  };
}

export function createSafeSchemaOptions(extraOptions = {}, hiddenFields = []) {
  const sanitize = (_doc, ret) => {
    delete ret.__v;
    for (const field of hiddenFields) {
      delete ret[field];
    }
    return ret;
  };

  return {
    timestamps: true,
    ...extraOptions,
    toJSON: {
      virtuals: true,
      transform: sanitize,
    },
    toObject: {
      virtuals: true,
      transform: sanitize,
    },
  };
}
