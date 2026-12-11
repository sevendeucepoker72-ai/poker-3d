// 2026-12-11 (player discipline step 7, P7-SPEC.md section 7) - the app's
// report client on the primary socket. The logic lives in the pure
// utils/reportPlayerClient.js (tests drive it with a fake socket).
import { getSocket } from './socketService';
import { createReportClient } from '../utils/reportPlayerClient';

export const { getReportConfig, sendReport } = createReportClient(getSocket);
