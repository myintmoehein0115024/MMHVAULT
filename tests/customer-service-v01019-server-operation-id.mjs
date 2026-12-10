import {randomBytes} from 'node:crypto';
// Server-only Node candidate. Database uniqueness and atomic issuance still required.
export const issueOperationId=()=>`op-${randomBytes(16).toString('hex')}`;
