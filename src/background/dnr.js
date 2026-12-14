import { DNR_RULE_IDS } from '../shared/constants.js';

export async function syncDnrRules(floatingTabs, hostTabId = null) {
  const entries = Object.values(floatingTabs || {});
  const needsFrameStripping =
    hostTabId != null || entries.some((entry) => entry.mode === 'pip');

  try {
    if (needsFrameStripping) {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [DNR_RULE_IDS.STRIP_FRAME_HEADERS],
        addRules: [
          {
            id: DNR_RULE_IDS.STRIP_FRAME_HEADERS,
            priority: 1,
            action: {
              type: 'modifyHeaders',
              responseHeaders: [
                { header: 'x-frame-options', operation: 'remove' },
                { header: 'content-security-policy', operation: 'remove' },
                { header: 'content-security-policy-report-only', operation: 'remove' },
              ],
            },
            condition: {
              urlFilter: '*',
              resourceTypes: ['sub_frame'],
            },
          },
        ],
      });
    } else {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [DNR_RULE_IDS.STRIP_FRAME_HEADERS],
      });
    }
  } catch (err) {
    console.warn('[BFT] Failed to update DNR session rules:', err);
  }
}
