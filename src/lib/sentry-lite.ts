// SPDX-License-Identifier: MIT
// Only the parts of Sentry VCT uses. Importing the whole package namespace kept
// the bundler from leaving out session replay, user feedback and the rest.
export { browserTracingIntegration, captureException, close, init } from '@sentry/browser';
