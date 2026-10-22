// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
/**
 * Beat grid entry point: tempo estimation and the mapping between audio seconds and musical
 * beats. All implementations are original M3DS code (S4d/e grid timing, S4f onset envelope,
 * S4g tempo/grid); this module only re-exports them for existing callers.
 */
export {BeatGrid,TapTempo} from './grid-timing.js';
export { ONSET_REFERENCE_RATE, ONSET_WARM_WINDOWS, FINE_ONSET_LEAD, onsetSettings, onsetDifference, onsetEnvelope, OnsetStream, onsetPeaks } from './onset-envelope.js';
export { estimateTempo, tempoFromEnvelope, estimateGridOffset, refineGrid, detectGrid, GridStream, gridFromParts, combRefine, gridFromEnvelopes } from './tempo-grid.js';
