import {randomBytes} from 'node:crypto';
// Server-only opaque reference; session/actor/epoch authorization and durable uniqueness are mandatory.
export const issuePreparationGrant=()=>`grant-${randomBytes(32).toString('hex')}`;
